// What the installer and uninstaller run:  node setup.mjs <claude-code|panel> <on|off>
//                                      node setup.mjs panel on [en|ar|both]
//                                      node setup.mjs check [en|ar]
//                                      node setup.mjs place <job file> <its fingerprint>
// The result is also written to setup-result.txt beside the program, which the installer shows.
// "check" only looks, and writes what it found to setup-check.txt.
import fs from "node:fs";
import path from "node:path";
import { loadConfig, panelDir, resources } from "../config.ts";
import { findClaudeCode } from "../engines/claude-code.ts";
import { claudeAccount } from "../engines/sign-in.ts";
import { placeFromFile } from "../extras/place.ts";
import { findPremiere } from "../premiere/readiness.ts";
import { describeFound } from "./check.ts";
import { connectClaudeCode, disconnectClaudeCode } from "./claude-code.ts";
import { PANEL_ID, installPanel, removePanel } from "./panel.ts";

const [what, action, language] = process.argv.slice(2);
// Started by Vibe Editor itself, as administrator, to put an effect where Premiere looks for it.
if (what === "place") process.exit(placeFromFile(action ?? "", language ?? ""));
const root = process.env.VIBE_RESOURCES ?? path.dirname(path.dirname(resources().helpers));
if (what === "check") {
  const program = findClaudeCode();
  const [premiere, claude] = await Promise.all([findPremiere(), program ? claudeAccount(program, process.env).check() : null]);
  const found = describeFound({ premiere, claude, panelIncluded: fs.existsSync(path.join(root, "panel", PANEL_ID)) }, action ?? "en");
  console.log(found);
  fs.writeFileSync(path.join(root, "setup-check.txt"), found);
  process.exit(0);
}
const { dataDir } = loadConfig();
const jobs: Record<string, () => Promise<{ ok: boolean; message: string }>> = {
  "claude-code on": () => connectClaudeCode([process.execPath, path.join(root, "app", "mcp.mjs")], dataDir),
  "claude-code off": () => disconnectClaudeCode(dataDir),
  "panel on": async () => {
    const result = installPanel(path.join(root, "panel", PANEL_ID), language);
    // The panel starts this program by itself; here it reads where it is.
    const program = path.join(root, "Vibe Editor.exe");
    if (result.ok && fs.existsSync(program)) {
      fs.mkdirSync(panelDir(), { recursive: true });
      fs.writeFileSync(path.join(panelDir(), "program.json"), JSON.stringify({ program }));
    }
    return result;
  },
  "panel off": async () => {
    fs.rmSync(panelDir(), { recursive: true, force: true });
    return removePanel();
  },
};
const job = jobs[`${what} ${action}`];
if (!job) {
  console.error("Usage: setup.mjs <claude-code|panel> <on|off>, or setup.mjs check [en|ar]");
  process.exit(2);
}
const result = await job();
console.log(result.message);
if (action === "on") fs.appendFileSync(path.join(root, "setup-result.txt"), `${result.message}\r\n`);
process.exit(result.ok ? 0 : 1);
