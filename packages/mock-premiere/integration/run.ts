// Runs the integration test and writes what happened to test-results/.
//
//   pnpm test:premiere --simulated        against the simulated Premiere (proves nothing about the real one)
//   pnpm test:premiere                    against the real Premiere; needs the panel installed and open
//   pnpm test:premiere --check            real, but only looks: no change to any project
//   add --claude                          also have Claude Code answer once, with your Claude plan
//   add --wait 300                        seconds to wait for the panel (default 180)
//
// For the real one: close Vibe Editor, make a NEW project named "vibe-editor-test", put a clip on
// its timeline, start this, then open Window, Extensions, Vibe Editor and enter the code shown.
// Any other project is left alone. Data is kept in a temporary folder that is deleted afterwards.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startBridge } from "@vibe/bridge";
import type { Bridge } from "@vibe/bridge";
import { loadConfig } from "@vibe/bridge/config";
import { ClaudeCodeEngine } from "@vibe/bridge/engines";
import { createLogger } from "@vibe/bridge/logger";
import { MemorySecretStore } from "@vibe/bridge/secrets";
import { ExecutorSession } from "@vibe/executor-core";
import { DEFAULT_PORT } from "@vibe/protocol";
import { BridgeClient } from "@vibe/protocol/client";
import { SimulatedPremiere } from "../src/model.ts";
import { runSuite } from "./suite.ts";

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const unknown = args.filter((arg, i) => !["--simulated", "--check", "--claude", "--wait"].includes(arg) && args[i - 1] !== "--wait");
if (unknown.length > 0) {
  console.error(`Not understood: ${unknown.join(" ")}\nUse: pnpm test:premiere [--simulated] [--check] [--claude] [--wait seconds]`);
  process.exit(2);
}
const simulated = args.includes("--simulated");
const wait = args.includes("--wait") ? Number(args[args.indexOf("--wait") + 1]) : 180;
if (!Number.isFinite(wait) || wait < 0) {
  console.error("--wait needs a number of seconds.");
  process.exit(2);
}

const defaults = loadConfig();
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-integration-"));
const log = createLogger({ dir: path.join(dataDir, "logs"), console: false });
const claude = args.includes("--claude") ? new ClaudeCodeEngine({ dataDir, log }) : undefined;
let bridge: Bridge;
try {
  // The panel looks for Vibe Editor on this port and no other.
  bridge = await startBridge({ ...defaults, port: simulated ? 0 : DEFAULT_PORT, dataDir, logToConsole: false }, log, {
    secrets: new MemorySecretStore(), // a stored API key is not looked at
    engines: () => [claude ?? new ClaudeCodeEngine({ dataDir, log })],
  });
} catch (error) {
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* a file in it is still open; Windows clears the temporary folder in time */
  }
  if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
  console.error("Vibe Editor is running. Close it first: the panel can be connected to only one of them.");
  process.exit(1);
}

let stopSimulation = () => {};
if (simulated) {
  const res = await fetch(`http://127.0.0.1:${bridge.port}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: bridge.key, role: "executor", name: "Simulated Premiere" }) });
  const { token } = (await res.json()) as { token: string };
  const premiere = new SimulatedPremiere({ projectName: "vibe-editor-test (simulated)" });
  const client: BridgeClient = new BridgeClient({ url: `ws://127.0.0.1:${bridge.port}/ws`, token, onMessage: (message) => void session.onMessage(message), onAuthenticated: () => session.onConnected() });
  const session = new ExecutorSession({ adapter: premiere, send: (message) => client.send(message) });
  client.start();
  stopSimulation = () => (session.stop(), client.stop());
} else if (wait > 0) {
  console.log(`Waiting up to ${wait} seconds for the panel. In Premiere: Window, Extensions, Vibe Editor.`);
}
const deadline = Date.now() + (simulated ? 10 : wait) * 1000;
while (Date.now() < deadline && !(bridge.state().executor && bridge.context.snapshot?.sequence)) await new Promise((resolve) => setTimeout(resolve, 250));

console.log(`\n=== ${simulated ? "SIMULATED PREMIERE - proves nothing about the real one" : "REAL PREMIERE"} ===\n`);
const MARK = { passed: "PASSED ", failed: "FAILED ", "not-run": "NOT RUN" };
const report = await runSuite({ bridge, claude, checkOnly: args.includes("--check"), onStep: (step) => console.log(`${MARK[step.result]}  ${step.what}\n         ${step.detail}`) });

const folder = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "test-results");
fs.mkdirSync(folder, { recursive: true });
const when = new Date().toISOString();
const file = path.join(folder, `${when.replace(/[:.]/g, "-")}-${simulated ? "simulated" : "real"}.json`);
fs.writeFileSync(file, JSON.stringify({ when, asked: simulated ? "simulated" : "real", onlyLooked: args.includes("--check"), ...report }, null, 2));
const count = (result: string) => report.steps.filter((step) => step.result === result).length;
console.log(`\n${report.kind}: ${count("passed")} passed, ${count("failed")} failed, ${count("not-run")} not run.`);
console.log(report.isEvidenceAboutPremiere ? `This is evidence that Vibe Editor works with Premiere ${report.premiereVersion}.` : "This is NOT evidence that Vibe Editor works in Premiere.");
console.log(`Written to test-results/${path.basename(file)}`);

stopSimulation();
await bridge.stop();
await new Promise((resolve) => setTimeout(resolve, 300)); // the renderer's browser lets go of its files
fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
process.exit(count("failed") > 0 ? 1 : 0);
