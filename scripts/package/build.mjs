// Builds what people download:
//
//   release/VibeEditor-<version>/                the finished program, ready to run
//     Start Vibe Editor.cmd, Try without Premiere.cmd
//     app/        the bridge, the simulated Premiere, the Claude Code connector and the setup helper
//     ui/         the chat interface
//     node/       a private copy of Node.js
//     ffmpeg/     FFmpeg, the LGPL build
//     templates/, tool-packs/, services/
//     LICENSE, NOTICE, THIRD-PARTY-NOTICES.txt, README.txt, VERSION
//   release/VibeEditor-<version>-portable.zip    that folder, zipped
//   release/VibeEditor-<version>-setup.exe       its installer (needs Inno Setup 6 on this computer)
//
// Run with:  pnpm package
//
//   --with-panel   also put the Premiere panel in. Off until the panel has passed
//                  docs/REAL_PREMIERE_CHECKLIST.md in a real Premiere. Needs what sign-cep.mjs needs.
//   --own-claude-code  keep the chat engine that runs your own Claude Code. For your own computer only:
//                  what is published must not have it (docs/ANTHROPIC_TERMS.md). Its names say so.
//   --to <folder>  write there instead of release/ (for trying a build while another one runs)
import { build } from "esbuild";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COMPONENTS, component } from "./components.mjs";
import { buildLauncher } from "./launcher.mjs";
import { signedPanel } from "./sign-cep.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
const withPanel = process.argv.includes("--with-panel");
// The test version has its own name, so it is never mistaken for the one meant for everybody.
const ownClaudeCode = process.argv.includes("--own-claude-code");
const name = `VibeEditor-${version}${withPanel ? "-with-panel" : ""}${ownClaudeCode ? "-personal-do-not-share" : ""}`;
const to = process.argv.indexOf("--to");
const release = to > 0 && process.argv[to + 1] ? path.resolve(process.env.INIT_CWD ?? ".", process.argv[to + 1]) : path.join(root, "release");
const out = path.join(release, name);
const zip = path.join(release, `${name}-portable.zip`);
const setup = path.join(release, `${name}-setup.exe`);
const step = (text) => console.log(`\n== ${text}`);

// Claude Code and its SDKs are Anthropic's, under its own terms, and are never in the release. The
// only package of theirs that may be is the open-source API client.
const NOT_OURS_TO_SHIP = /^@anthropic-ai\/(?!sdk$)/;

// First, because it is the step that can be refused.
const panel = withPanel ? (step("Building and signing the Premiere panel"), await signedPanel()) : null;

step("Building the interface");
const ui = spawnSync("pnpm build:ui", { cwd: root, stdio: "inherit", shell: true });
if (ui.status !== 0) process.exit(ui.status ?? 1);

step(`Writing ${path.relative(root, out)}`);
// Windows does not allow writing to a program that is running; find out before anything is deleted.
try {
  if (fs.existsSync(path.join(out, "node", "node.exe"))) fs.closeSync(fs.openSync(path.join(out, "node", "node.exe"), "r+"));
} catch {
  console.error("The Vibe Editor in that folder is running. Close its window first, or build somewhere else with --to <folder>. Nothing was changed.");
  process.exit(1);
}
fs.rmSync(out, { recursive: true, force: true });
for (const file of [zip, setup]) fs.rmSync(file, { force: true });
fs.mkdirSync(path.join(out, "app"), { recursive: true });

// Every bundled program first learns where its files are: the folder above app/.
const banner = [
  'import { createRequire as __vibeRequire } from "node:module";',
  'import { fileURLToPath as __vibePath } from "node:url";',
  "const require = __vibeRequire(import.meta.url);",
  'process.env.VIBE_RESOURCES ??= __vibePath(new URL("..", import.meta.url));',
].join("\n");
const bundle = async (entry, file) => {
  const result = await build({
    entryPoints: [path.join(root, entry)],
    outfile: path.join(out, "app", file),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    banner: { js: banner },
    legalComments: "none",
    metafile: true,
    logLevel: "warning",
  });
  return Object.keys(result.metafile.inputs);
};
const inputs = [...(await bundle("packages/bridge/src/main.ts", "bridge.mjs")), ...(await bundle("packages/mock-premiere/src/main.ts", "simulator.mjs")), ...(await bundle("packages/bridge/src/mcp.ts", "mcp.mjs")), ...(await bundle("packages/bridge/src/setup/main.ts", "setup.mjs"))];
fs.copyFileSync(path.join(here, "demo.mjs"), path.join(out, "app", "demo.mjs"));

const copy = (from, to = from) => fs.cpSync(path.join(root, from), path.join(out, to), { recursive: true });
copy("packages/ui/dist", "ui");
copy("templates");
copy("tool-packs");
fs.mkdirSync(path.join(out, "services", "analysis"), { recursive: true });
for (const file of ["transcribe.py", "requirements.txt"]) copy(`services/analysis/${file}`);
copy("services/helpers.json");
copy("services/extras.json");
fs.writeFileSync(path.join(out, "repository.json"), `${JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(root, "repository.json"), "utf8")), inChatClaudeCode: ownClaudeCode }, null, 2)}\n`);
for (const file of ["LICENSE", "NOTICE"]) copy(file);
for (const file of ["Start Vibe Editor.cmd", "Try without Premiere.cmd", "README.txt"]) fs.copyFileSync(path.join(here, "files", file), path.join(out, file));
if (withPanel) {
  // With the panel it is started and used differently.
  fs.copyFileSync(path.join(here, "files", "README-panel.txt"), path.join(out, "README.txt"));
}
fs.writeFileSync(path.join(out, "VERSION"), `VibeEditor ${version}\n`);

copy("assets/brand/icon.ico", "icon.ico");
if (panel) {
  fs.cpSync(panel, path.join(out, "panel", path.basename(panel)), { recursive: true });
  buildLauncher(path.join(out, "Vibe Editor.exe"));
  fs.copyFileSync(path.join(here, "files", "Add panel to Premiere.cmd"), path.join(out, "Add panel to Premiere.cmd"));
}

step("Listing the licences of what was bundled");
// Packages whose code is inside the bundles, plus the interface's (bundled by Vite).
const packageDirs = new Set();
for (const input of inputs) {
  const at = input.lastIndexOf("node_modules/");
  if (at < 0) continue;
  const rest = input.slice(at + "node_modules/".length).split("/");
  const packageName = rest[0].startsWith("@") ? `${rest[0]}/${rest[1]}` : rest[0];
  packageDirs.add(path.join(root, input.slice(0, at), "node_modules", packageName));
}
const uiModules = path.join(root, "packages", "ui", "node_modules");
for (const packageName of ["react", "react-dom", "@fontsource/ibm-plex-sans-arabic"]) packageDirs.add(fs.realpathSync(path.join(uiModules, packageName)));
packageDirs.add(path.join(fs.realpathSync(path.join(uiModules, "react-dom")), "..", "scheduler"));
const notices = [];
// Permissive licences only, and the Open Font License for fonts shipped unchanged with its text. Anything else stops the build until someone has read it.
const ALLOWED = /^(MIT|Apache-2\.0|ISC|BSD-2-Clause|BSD-3-Clause|0BSD|Unlicense|OFL-1\.1)$/;
for (const dir of [...packageDirs].sort()) {
  if (!fs.existsSync(path.join(dir, "package.json"))) continue;
  const info = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  if (info.name.startsWith("@vibe/")) continue;
  if (!ALLOWED.test(String(info.license))) throw new Error(`${info.name} has the licence "${info.license}", which has not been reviewed for redistribution. Nothing was packaged.`);
  const file = fs.readdirSync(dir).find((entry) => /^licen[sc]e(\.md|\.txt)?$/i.test(entry));
  if (NOT_OURS_TO_SHIP.test(info.name)) throw new Error(`${info.name} must not be in the release.`);
  notices.push({ name: info.name, version: info.version, license: info.license, text: file ? fs.readFileSync(path.join(dir, file), "utf8").trim() : `(The package has no licence file. Its package.json declares: ${info.license}.)` });
}
const seen = new Set();
const unique = notices.filter((n) => !seen.has(`${n.name}@${n.version}`) && seen.add(`${n.name}@${n.version}`));
fs.writeFileSync(
  path.join(out, "THIRD-PARTY-NOTICES.txt"),
  `Vibe Editor ${version} contains code from the open-source packages below.\nVibe Editor itself is under the Apache License 2.0 (see LICENSE).\n\n` +
    unique.map((n) => `${"=".repeat(78)}\n${n.name} ${n.version}  (${n.license})\n${"=".repeat(78)}\n${n.text}\n`).join("\n") +
    `\n${"=".repeat(78)}\nPrograms included beside it\n${"=".repeat(78)}\n
${COMPONENTS.node.name} ${COMPONENTS.node.version}, unchanged, in the folder node.
  Licences: node\\LICENSE.   Source: ${COMPONENTS.node.source}

${COMPONENTS.ffmpeg.name} ${COMPONENTS.ffmpeg.version}, unchanged, in the folder ffmpeg.
  This software uses FFmpeg under the LGPL. Vibe Editor starts it as a separate program; you
  may replace the files in that folder with your own build of FFmpeg.
  Licence: ffmpeg\\LICENSE.txt
  Download:       ${COMPONENTS.ffmpeg.url}
  Source:         ${COMPONENTS.ffmpeg.source}
  Build scripts (they name the source of every library inside): ${COMPONENTS.ffmpeg.buildScripts}
`,
);
console.log(unique.map((n) => `  ${n.name} ${n.version} (${n.license})`).join("\n"));

step("Checking nothing personal or secret went in");
const text = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? text(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
const personal = [root.replace(/\\/g, "/"), root, process.env.USERPROFILE].filter(Boolean);
for (const file of text(out)) {
  const body = fs.readFileSync(file, "latin1");
  const hit = personal.find((needle) => body.includes(needle)) ?? /sk-ant-[A-Za-z0-9_-]{20,}/.exec(body)?.[0].slice(0, 10);
  if (hit) throw new Error(`${path.relative(out, file)} contains "${hit}", which must not be released.`);
}

step("Adding Node.js and FFmpeg");
// After the check above: these are other people's files, taken as they are and checked by fingerprint.
const nodeDir = await component(root, "node");
fs.mkdirSync(path.join(out, "node"));
for (const file of ["node.exe", "LICENSE"]) fs.copyFileSync(path.join(nodeDir, file), path.join(out, "node", file));
const ffmpegDir = await component(root, "ffmpeg");
fs.mkdirSync(path.join(out, "ffmpeg"));
fs.copyFileSync(path.join(ffmpegDir, "LICENSE.txt"), path.join(out, "ffmpeg", "LICENSE.txt"));
for (const file of fs.readdirSync(path.join(ffmpegDir, "bin"))) if (file !== "ffplay.exe") fs.copyFileSync(path.join(ffmpegDir, "bin", file), path.join(out, "ffmpeg", file));
const built = execFileSync(path.join(out, "ffmpeg", "ffmpeg.exe"), ["-hide_banner", "-version"], { encoding: "utf8" });
if (/--enable-(gpl|nonfree)/.test(built)) throw new Error("This FFmpeg is not the LGPL build. Nothing was packaged.");
console.log(`  Node.js ${execFileSync(path.join(out, "node", "node.exe"), ["--version"], { encoding: "utf8" }).trim()}\n  ${built.split("\n")[0].trim()}`);

step("Zipping");
execFileSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-a", "-c", "-f", zip, "-C", path.dirname(out), name], { stdio: "inherit" });

step("Building the installer");
const iscc = [process.env.VIBE_ISCC, path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Inno Setup 6", "ISCC.exe"), path.join(process.env["ProgramFiles(x86)"] ?? "", "Inno Setup 6", "ISCC.exe")].find((file) => file && fs.existsSync(file));
if (iscc) execFileSync(iscc, ["/Qp", `/DAppVersion=${version}`, `/DPayload=${out}`, `/DOutDir=${path.dirname(setup)}`, `/F${path.basename(setup, ".exe")}`, ...(withPanel ? ["/DWithPanel"] : []), path.join(here, "installer", "vibe-editor.iss")], { stdio: "inherit" });
else console.log("  Skipped: Inno Setup 6 was not found (https://jrsoftware.org/isinfo.php). The portable zip is complete without it.");

const megabytes = (file) => (fs.statSync(file).size / 1048576).toFixed(1);
console.log(`\nDone.\n  folder:    ${out}\n  portable:  ${zip} (${megabytes(zip)} MB)${iscc ? `\n  installer: ${setup} (${megabytes(setup)} MB, not signed)` : ""}\n`);
