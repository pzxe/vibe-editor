// Is Premiere ready to be worked with, and if not, exactly what is missing?
//
// Each step is found out on its own and reports what was actually seen. A step that could not be
// looked at says "unknown", never a guess at the cause. Nothing here changes anything: Windows is
// asked what is installed and running, and the rest comes from the connected panel. No Adobe file
// is opened, and how Premiere is licensed is neither looked at nor commented on.
import { execFile } from "node:child_process";
import path from "node:path";
import type { ExecutorInfo, PremiereStep, ProjectSnapshot } from "@vibe/protocol";
import { childEnv } from "@vibe/renderer";
import { panelAdded } from "../setup/panel.ts";

/** The oldest Premiere the panel's manifest accepts. */
export const MIN_PREMIERE = [26, 3] as const;

export interface PremiereFound {
  /** versions installed, newest first; null when Windows did not answer */
  installed: string[] | null;
  /** version of the Premiere that is running; "" when its version could not be read */
  running: string | null;
  /** our panel is where Premiere looks for panels */
  added: boolean;
}

// Windows' own list of installed programs, the program that opens .prproj files, and the running
// programs. Versions only: no path leaves this script.
const PROBE = `$ErrorActionPreference='SilentlyContinue'
$v=@()
foreach($k in 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'){$v+=@(Get-ItemProperty $k|Where-Object{$_.DisplayName -match '^Adobe Premiere Pro'}|ForEach-Object{[string]$_.DisplayVersion})}
$id=(Get-ItemProperty 'Registry::HKEY_CLASSES_ROOT\\.prproj').'(default)'
if($id -and ((Get-ItemProperty ('Registry::HKEY_CLASSES_ROOT\\'+$id+'\\shell\\open\\command')).'(default)' -match '^"([^"]+Premiere Pro[^"]*\\.exe)"') -and (Test-Path -LiteralPath $Matches[1])){$v+=(Get-Item -LiteralPath $Matches[1]).VersionInfo.ProductVersion}
$p=Get-Process|Where-Object{$_.ProcessName -match '^Adobe Premiere Pro'}|Select-Object -First 1
$r=$null
if($p){$r=[string]$p.MainModule.FileVersionInfo.ProductVersion;$v+=$r}
@{versions=@($v|Where-Object{$_});running=$r}|ConvertTo-Json -Compress`;

const parts = (version: string) => version.split(".").map((part) => Number.parseInt(part, 10) || 0);
const newestFirst = (a: string, b: string) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 4; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  return 0;
};
export const supported = (version: string) => {
  const [major = 0, minor = 0] = parts(version);
  return major > MIN_PREMIERE[0] || (major === MIN_PREMIERE[0] && minor >= MIN_PREMIERE[1]);
};

/** Reads what the probe printed. */
export function readProbe(output: string): Pick<PremiereFound, "installed" | "running"> {
  try {
    const { versions, running } = JSON.parse(output) as { versions?: unknown; running?: unknown };
    if (!Array.isArray(versions)) return { installed: null, running: null };
    const clean = versions.filter((version): version is string => typeof version === "string" && /^\d+(\.\d+)*$/.test(version));
    // Windows lists 26.5.1 and the program itself says 26.5.1.1 or 26.5.1.0: one Premiere, not two.
    const short = [...new Set(clean.map((version) => version.split(".").slice(0, 3).join(".")))];
    return { installed: short.sort(newestFirst), running: typeof running === "string" ? running.split(".").slice(0, 3).join(".") : null };
  } catch {
    return { installed: null, running: null };
  }
}

export async function findPremiere(): Promise<PremiereFound> {
  const added = panelAdded();
  if (process.platform !== "win32") return { installed: null, running: null, added };
  const powershell = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const output = await new Promise<string>((resolve) => {
    execFile(powershell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(PROBE, "utf16le").toString("base64")], { timeout: 20_000, windowsHide: true, env: childEnv() }, (error, stdout) => resolve(error ? "" : stdout));
  });
  return { ...readProbe(output), added };
}

export interface Connected {
  executor: ExecutorInfo | null;
  snapshot: ProjectSnapshot | null;
  /** what Premiere answered when the last read failed */
  trouble: string | null;
}

/** What an edit needs. Anything else that is missing only switches off its own tools. */
const EDITING = ["plan.execute", "clip.move", "clip.trim", "sequence.clone"];

export function premiereSteps(found: PremiereFound, { executor, snapshot, trouble }: Connected): PremiereStep[] {
  const real = executor !== null && !executor.capabilities.simulated;
  const step = (id: PremiereStep["id"], state: PremiereStep["state"], detail: string | null = null): PremiereStep => ({ id, state, detail: detail?.slice(0, 300) ?? null });
  const NO_ANSWER = "Windows did not answer, so this is not known.";

  // A connected panel settles the first steps, whatever Windows says.
  const version = real ? executor.host.version : (found.running || found.installed?.[0]) ?? null;
  const running = real || found.running !== null;
  const unknown = !real && found.installed === null;
  const steps = [
    unknown ? step("installed", "unknown", NO_ANSWER) : step("installed", version || running ? "ok" : "no", version || running ? null : "Not found"),
    version ? step("version", supported(version) ? "ok" : "no", supported(version) ? `Version ${version}` : "This version is too old. Vibe Editor's panel needs 26.3 or later.") : step("version", running ? "unknown" : "waiting"),
    unknown ? step("running", "unknown", NO_ANSWER) : step("running", running ? "ok" : "no", running ? null : "Premiere is not running."),
    step("added", found.added || real ? "ok" : "no", found.added || real ? null : "The Vibe Editor panel has not been added to Premiere on this computer."),
  ];
  if (!real) {
    const why = executor ? "Connected to the simulated Premiere, not to the real one." : "The panel has not connected. In Premiere, open Window, Extensions, Vibe Editor.";
    return [...steps, step("panel", "no", why), ...(["project", "sequence", "read", "edit"] as const).map((id) => step(id, "waiting"))];
  }
  steps.push(step("panel", "ok"));
  const missing = EDITING.filter((feature) => executor.capabilities.features[feature] !== true);
  const edit = missing.length > 0 ? step("edit", "no", `This Premiere does not offer: ${missing.join(", ")}`) : null;
  if (trouble) return [...steps, step("project", "unknown"), step("sequence", "unknown"), step("read", "no", `Premiere reported a problem while reading: ${trouble}`), edit ?? step("edit", "waiting")];
  if (!snapshot) return [...steps, step("project", "unknown"), step("sequence", "unknown"), step("read", "waiting"), edit ?? step("edit", "waiting")];
  const project = snapshot.project.name !== "";
  return [
    ...steps,
    project ? step("project", "ok") : step("project", "no", "No project is open in Premiere."),
    snapshot.sequence ? step("sequence", "ok") : step("sequence", project ? "no" : "waiting", project ? "No sequence is open." : null),
    step("read", snapshot.sequence ? "ok" : "waiting"),
    // "ok" means the interface offers it. Only docs/REAL_PREMIERE_CHECKLIST.md can show that it works.
    edit ?? step("edit", snapshot.sequence ? "ok" : "waiting"),
  ];
}
