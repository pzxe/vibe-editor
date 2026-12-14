// "This computer" in Settings: what Vibe Editor found here, and what to do about what is missing.
// Only names and versions are reported, never paths or anything about the person.
import { execFile } from "node:child_process";
import path from "node:path";
import type { ComputerCheck, ExecutorInfo } from "@vibe/protocol";
import { childEnv } from "@vibe/renderer";
import { NOT_CONNECTED } from "./registry/tools.ts";

const FOUND = "Found";
const NOT_FOUND = "Not found";

export interface Found {
  version: string;
  executor: ExecutorInfo | null;
  /** null: this version's chat does not use it */
  claudeCode: boolean | null;
  ffmpeg: boolean;
  browser: boolean;
  speech: boolean;
  gpu: string | null;
}

export function computerChecks(found: Found): ComputerCheck[] {
  const { executor } = found;
  return [
    { id: "bridge", ok: true, detail: `Version ${found.version}`, hint: null },
    executor
      ? { id: "premiere", ok: true, detail: `Version ${executor.host.version}`, hint: null }
      : { id: "premiere", ok: false, detail: NOT_CONNECTED, hint: "The panel has not connected. In Premiere, open Window, Extensions, Vibe Editor." },
    ...(found.claudeCode === null ? [] : [{ id: "claude-code" as const, ok: found.claudeCode, detail: found.claudeCode ? FOUND : NOT_FOUND, hint: found.claudeCode ? null : "Install it from code.claude.com and sign in with your Claude account. Or choose Claude API and use your own key." }]),
    { id: "ffmpeg", ok: found.ffmpeg, detail: found.ffmpeg ? FOUND : NOT_FOUND, hint: found.ffmpeg ? null : "Needed to look at and listen to footage, and to make graphics. Install Vibe Editor again to put it back." },
    { id: "browser", ok: found.browser, detail: found.browser ? FOUND : NOT_FOUND, hint: found.browser ? null : "Needed to draw graphics and captions. Install Google Chrome or Microsoft Edge." },
    { id: "speech", ok: found.speech, detail: found.speech ? "Ready" : "Not set up", hint: null },
    { id: "gpu", ok: found.gpu !== null, detail: found.gpu ?? NOT_FOUND, hint: null },
  ];
}

let gpu: Promise<string | null> | null = null;
/** The graphics card's name, asked of Windows once. */
export function graphicsCard(): Promise<string | null> {
  gpu ??= new Promise((resolve) => {
    if (process.platform !== "win32") return resolve(null);
    const powershell = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    execFile(powershell, ["-NoProfile", "-NonInteractive", "-Command", "(Get-CimInstance Win32_VideoController).Name -join ', '"], { timeout: 20_000, windowsHide: true, env: childEnv() }, (error, stdout) => resolve(error ? null : stdout.trim().slice(0, 200) || null));
  });
  return gpu;
}
