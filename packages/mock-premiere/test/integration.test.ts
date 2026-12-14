// The integration test itself, tried on the simulated Premiere: that it never touches a project
// not made for it, always puts things back, and never calls a simulated pass real.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { startBridge } from "@vibe/bridge";
import { loadConfig } from "@vibe/bridge/config";
import { createLogger } from "@vibe/bridge/logger";
import { findFfmpeg } from "@vibe/bridge/media";
import { MemorySecretStore } from "@vibe/bridge/secrets";
import { ExecutorSession } from "@vibe/executor-core";
import { BridgeClient } from "@vibe/protocol/client";
import { runSuite } from "../integration/suite.ts";
import type { Report, StepId, SuiteOptions } from "../integration/suite.ts";
import { SimulatedPremiere } from "../src/model.ts";
import type { SimulatedPremiereOptions } from "../src/model.ts";

const cleanup: Array<() => void | Promise<void>> = [];
after(async () => {
  for (const fn of cleanup.reverse()) await fn();
});
const graphics = loadConfig().graphics;
const canDraw = graphics?.browser != null && findFfmpeg() !== null;

async function world(options: SimulatedPremiereOptions | null) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-suite-"));
  const bridge = await startBridge({ host: "127.0.0.1", port: 0, dataDir, uiDir: dataDir, allowedOrigins: [], authTimeoutMs: 500, commandTimeoutMs: 1000, planTimeoutMs: 5000, logToConsole: false, graphics }, createLogger({ console: false }), { secrets: new MemorySecretStore(), findPremiere: async () => ({ installed: [], running: null, added: false }) });
  cleanup.push(async () => {
    await bridge.stop();
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const premiere = new SimulatedPremiere(options ?? {});
  if (options) {
    const res = await fetch(`http://127.0.0.1:${bridge.port}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: bridge.key, role: "executor", name: "t" }) });
    const { token } = (await res.json()) as { token: string };
    const client: BridgeClient = new BridgeClient({ url: `ws://127.0.0.1:${bridge.port}/ws`, token, onMessage: (m) => void session.onMessage(m), onAuthenticated: () => session.onConnected() });
    const session = new ExecutorSession({ adapter: premiere, send: (m) => client.send(m), debounceMs: 20 });
    client.start();
    cleanup.push(() => (session.stop(), client.stop()));
    for (let i = 0; i < 100 && !bridge.context.snapshot; i++) await new Promise((r) => setTimeout(r, 20));
  }
  return { premiere, run: (extra: Partial<SuiteOptions> = {}) => runSuite({ bridge, settleMs: 1500, ...extra }) };
}
const result = (report: Report, id: StepId) => report.steps.find((step) => step.id === id)!.result;
const testProject = "vibe-editor-test";

test("all editing steps pass on the simulated Premiere, everything is put back, and it is labelled simulated", async () => {
  const { premiere, run } = await world({ projectName: testProject });
  const before = JSON.stringify(await premiere.readSnapshot());
  const report = await run();
  for (const id of ["panel", "project", "sequence", "read", "move", "undo"] as StepId[]) assert.equal(result(report, id), "passed", JSON.stringify(report.steps));
  assert.equal(result(report, "title"), canDraw ? "passed" : "not-run", JSON.stringify(report.steps));
  assert.equal(result(report, "claude"), "not-run");
  assert.ok(premiere.appliedCount >= 2);
  const clips = (text: string) => JSON.stringify((JSON.parse(text) as { sequence: { videoTracks: Array<{ clips: Array<{ name: string; start: number }> }> } }).sequence.videoTracks.flatMap((track) => track.clips.map((clip) => [clip.name, clip.start])));
  assert.equal(clips(JSON.stringify(await premiere.readSnapshot())), clips(before));
  assert.equal(report.kind, "SIMULATED PREMIERE");
  assert.equal(report.isEvidenceAboutPremiere, false);
  assert.equal(report.premiereVersion, null);
});

test("any other project is left alone", async () => {
  const { premiere, run } = await world({ projectName: "My wedding film" });
  const report = await run();
  assert.equal(result(report, "project"), "failed");
  for (const id of ["title", "move", "undo"] as StepId[]) assert.equal(result(report, id), "not-run");
  assert.equal(premiere.appliedCount, 0);
  assert.ok(!JSON.stringify(report).includes("wedding"), "its name is not written down either");
});

test("only looking changes nothing, and nothing connected passes nothing", async () => {
  const looking = await world({ projectName: testProject });
  const report = await looking.run({ checkOnly: true });
  assert.equal(result(report, "read"), "passed");
  assert.equal(result(report, "move"), "not-run");
  assert.equal(looking.premiere.appliedCount, 0);

  const nothing = await (await world(null)).run();
  assert.equal(nothing.kind, "NO PREMIERE CONNECTED");
  assert.equal(result(nothing, "panel"), "failed");
  assert.ok(!nothing.steps.some((step) => step.result === "passed"));
});

test("an edit that Premiere says worked but did not is found out", async () => {
  const { run } = await world({ projectName: testProject, faults: { ignore: ["clip.move"] } });
  const report = await run();
  assert.equal(result(report, "move"), "failed");
  assert.equal(report.isEvidenceAboutPremiere, false);
});
