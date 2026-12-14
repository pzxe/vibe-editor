// What happens when something dies in the middle of a change: Premiere closes, Premiere hangs,
// the bridge itself stops. The rule under test: a change that was sent and never answered is
// reported as "outcome unknown", never as "nothing changed" and never as done.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, test } from "node:test";
import { startBridge } from "@vibe/bridge";
import type { Bridge } from "@vibe/bridge";
import { ClaudeApiEngine } from "@vibe/bridge/engines";
import { lastToolResults, scripted } from "@vibe/bridge/engines/testing";
import type { ScriptedResponse } from "@vibe/bridge/engines/testing";
import { HistoryStore } from "@vibe/bridge/history";
import { createLogger } from "@vibe/bridge/logger";
import { MemorySecretStore } from "@vibe/bridge/secrets";
import { ExecutorSession } from "@vibe/executor-core";
import type { ExecutionReport, HistoryRecord, Operation } from "@vibe/protocol";
import { BridgeClient } from "@vibe/protocol/client";
import { SimulatedPremiere } from "../src/model.ts";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-recovery-"));
const log = createLogger({ console: false });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const config = (dir: string) => ({ host: "127.0.0.1" as const, port: 0, dataDir: dir, uiDir: dir, allowedOrigins: [], authTimeoutMs: 500, commandTimeoutMs: 300, planTimeoutMs: 600, logToConsole: false });
let bridge: Bridge;
const cleanup: Array<() => void | Promise<void>> = [];

type Params = Parameters<ReturnType<typeof scripted>["streamer"]>[0];
const steps: Array<ScriptedResponse | ((params: Params) => ScriptedResponse)> = [];
const script = scripted(
  Array.from({ length: 20 }, () => (params: Params) => {
    const step = steps.shift();
    if (!step) throw new Error("the test did not script this request");
    return typeof step === "function" ? step(params) : step;
  }),
);
const overrides = { secrets: new MemorySecretStore(), engines: (apiKey: () => string | null) => [new ClaudeApiEngine({ apiKey, log, streamer: script.streamer })], media: null, graphics: null, speech: null, assets: null };

before(async () => {
  bridge = await startBridge(config(dataDir), log, overrides);
});
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
  for (let i = 0; i < 50 && bridge.state().executor !== null; i++) await sleep(20);
  bridge.chat.clear();
  steps.length = 0;
});
after(async () => {
  await bridge.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** A simulated Premiere whose `apply` can be made to misbehave at a chosen step. */
class Flaky extends SimulatedPremiere {
  applied = 0;
  beforeApply: (n: number) => Promise<void> | void = () => {};
  failReadAfter = -1;
  override async apply(operation: Operation) {
    await this.beforeApply(this.applied + 1);
    const result = await super.apply(operation);
    this.applied++;
    return result;
  }
  override async readSnapshot() {
    if (this.failReadAfter >= 0 && this.applied > this.failReadAfter) throw new Error("the project could not be read");
    return super.readSnapshot();
  }
}

async function connect(premiere: SimulatedPremiere, to: Bridge = bridge) {
  const res = await fetch(`http://127.0.0.1:${to.port}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: to.key, role: "executor", name: "test" }) });
  const token = ((await res.json()) as { token: string }).token;
  const client: BridgeClient = new BridgeClient({ url: `ws://127.0.0.1:${to.port}/ws`, token, onMessage: (m) => void session.onMessage(m), onAuthenticated: () => session.onConnected() });
  const session = new ExecutorSession({ adapter: premiere, send: (m) => client.send(m), playheadPollMs: 50, debounceMs: 30 });
  client.start();
  const stop = () => (session.stop(), client.stop());
  cleanup.push(stop);
  for (let i = 0; i < 200 && to.context.snapshot?.sequence == null; i++) await sleep(10);
  assert.ok(to.context.snapshot?.sequence, "the timeline arrived");
  return { stop };
}

const named = (premiere: SimulatedPremiere, name: string) => premiere.clips().find((c) => c.name === name)!;
const twoMoves = (premiere: SimulatedPremiere): Operation[] => [
  { type: "clip.move", clipId: named(premiere, "Reaction cam.mp4").id, start: 100 },
  { type: "clip.setDisabled", clipId: named(premiere, "Music bed.wav").id, disabled: true },
];

test("Premiere closing in the middle of a change is recorded as 'outcome unknown', not as 'nothing changed'", async () => {
  const premiere = new Flaky();
  const { stop } = await connect(premiere);
  // the connection drops after the first step went in; Premiere itself carries on
  premiere.beforeApply = (n) => {
    if (n === 2) stop();
  };
  const record = await bridge.plans.applyNow({ title: "Two changes", request: "test", operations: twoMoves(premiere) });
  assert.equal(record.status, "unknown");
  assert.deepEqual(record.operations.map((o) => o.result), ["unknown", "unknown"]);
  assert.match(record.note!, /^Premiere disconnected while this change was running, so it may have been applied in part or in full\./);
  assert.equal(record.inverse, null, "no undo is offered for something nobody saw finish");
  assert.equal(named(premiere, "Reaction cam.mp4").start, 100, "and indeed the first step had been applied");
  assert.deepEqual(bridge.history.get(record.id)!.status, "unknown", "it is in the history");
  assert.deepEqual(bridge.history.recoverInterrupted(), [], "and its journal entry is closed");
  // the pipeline is free again
  await assert.rejects(bridge.plans.applyNow({ title: "Next", request: "test", operations: twoMoves(premiere) }), /not connected|No sequence/i);
});

test("Premiere hanging on a step ends in 'outcome unknown' after the time limit, and the next change is not blocked", async () => {
  const premiere = new Flaky();
  await connect(premiere);
  let release = () => {};
  premiere.beforeApply = (n) => (n === 1 ? new Promise<void>((resolve) => (release = resolve)) : undefined);
  const started = Date.now();
  const record = await bridge.plans.applyNow({ title: "Hangs", request: "test", operations: twoMoves(premiere) });
  assert.ok(Date.now() - started < 3000, "it gave up at the time limit");
  assert.equal(record.status, "unknown");
  assert.match(record.note!, /^Premiere stopped answering while this change was running/);
  release();
});

test("in the chat, Claude is told the outcome is unknown and the person sees it in words", async () => {
  const premiere = new Flaky();
  const { stop } = await connect(premiere);
  premiere.beforeApply = (n) => {
    if (n === 2) stop();
  };
  bridge.chat.setKey("sk-ant-test-" + "k".repeat(40));
  bridge.chat.setEngine("claude-api");
  steps.push(
    { content: [{ type: "tool_use", id: "t1", name: "timeline_edit", input: { title: "Two changes", snapshotVersion: bridge.context.snapshot!.version, operations: twoMoves(premiere) } }] },
    (params) => {
      const result = lastToolResults(params)[0]!;
      assert.match(result.content, /"status":"OUTCOME UNKNOWN\. Premiere stopped answering while this ran: some, all or none of it may have been applied\. Do not say it failed and do not say it worked\./);
      assert.doesNotMatch(result.content, /nothing changed/i);
      return { content: [{ type: "text", text: "Premiere stopped answering, so I cannot tell whether the change went in. Please look at the timeline." }] };
    },
  );
  await bridge.chat.send("Move the reaction cam and mute the music", []);
  for (let i = 0; i < 300 && bridge.chat.state().busy; i++) await sleep(10);
  const items = bridge.chat.state().items;
  const edit = items.find((i) => i.kind === "edit")!;
  assert.deepEqual([edit.kind === "edit" && edit.status, edit.kind === "edit" && edit.undo], ["unknown", "none"]);
  assert.ok(items.some((i) => i.kind === "notice" && /may have been applied in part or in full/.test(i.text)));
});

test("a step Premiere took but could not show afterwards is reported as done and unchecked, not as failed", async () => {
  const premiere = new Flaky();
  premiere.failReadAfter = 0;
  const sent: unknown[] = [];
  const session = new ExecutorSession({ adapter: premiere, send: (m) => (sent.push(m), true), playheadPollMs: 10_000, debounceMs: 10 });
  cleanup.push(() => session.stop());
  session.onConnected();
  for (let i = 0; i < 100 && !sent.some((m) => (m as { type: string }).type === "executor.snapshot"); i++) await sleep(10);
  const version = (sent.find((m) => (m as { type: string }).type === "executor.snapshot") as { payload: { snapshot: { version: number } } }).payload.snapshot.version;
  const [first, second] = twoMoves(premiere);
  await session.onMessage({ v: 1, id: "m1", type: "executor.command", payload: { commandId: "c1", command: { name: "plan.execute", planId: "p", baseVersion: version, approval: { approvedAt: new Date().toISOString(), by: "person", operationIds: ["a", "b"] }, checkpoint: true, checkpointLabel: "x", operations: [{ id: "a", operation: first! }, { id: "b", operation: second! }] } } } as never);
  const answer = sent.find((m) => (m as { type: string }).type === "executor.result") as { payload: { ok: boolean; data: ExecutionReport } };
  assert.equal(answer.payload.ok, true);
  assert.deepEqual(answer.payload.data.results.map((r) => [r.status, r.verified]), [["done", false], ["skipped", null]]);
  assert.match(answer.payload.data.results[0]!.mismatches[0]!, /^The result could not be read back: the project could not be read/);
});

test("the bridge stopping in the middle of a change leaves a trace, and the next start says so", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-recovery-crash-"));
  // What the bridge writes just before asking Premiere, as left behind by a process that then died:
  const journal = new HistoryStore(dir);
  const cut: HistoryRecord = {
    id: "act-cutshort", createdAt: new Date().toISOString(), finishedAt: new Date().toISOString(), kind: "plan", title: "Move the reaction cam", request: "move it", source: "engine", status: "unknown",
    sequence: { id: "seq-demo", name: "Demo Sequence" },
    operations: [{ id: "op-1", operation: { type: "clip.move", clipId: "c", start: 100 }, description: "Move the clip", destructive: false, approved: true, result: "unknown", error: null, verified: null, mismatches: [], affected: [] }],
    checkpoint: null, inverse: null, target: null, undoneBy: null, rolledBackBy: null, approvedBy: "policy", planId: null,
    note: "Vibe Editor stopped while this change was running, so it may have been applied in part or in full.",
  };
  journal.begin(cut);
  journal.close();

  const second = await startBridge(config(dir), log, overrides);
  try {
    assert.equal(second.history.get("act-cutshort")!.status, "unknown", "it is in the history now");
    const items = second.chat.state().items;
    assert.deepEqual(items.map((i) => i.kind), ["edit", "notice"]);
    const edit = items[0]!;
    const notice = items[1]!;
    assert.ok(edit.kind === "edit" && edit.status === "unknown" && edit.title === "Move the reaction cam");
    assert.ok(notice.kind === "notice" && /^"Move the reaction cam": Vibe Editor stopped while this change was running/.test(notice.text));
    assert.deepEqual(second.history.recoverInterrupted(), [], "it is reported once");
  } finally {
    await second.stop();
  }
  // a third start has nothing to report
  const third = await startBridge(config(dir), log, overrides);
  try {
    assert.deepEqual(third.chat.state().items, []);
    assert.equal(third.history.recent().length, 1);
  } finally {
    await third.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a change that finishes normally leaves nothing in the journal", async () => {
  const premiere = new Flaky();
  await connect(premiere);
  const record = await bridge.plans.applyNow({ title: "Fine", request: "test", operations: twoMoves(premiere) });
  assert.equal(record.status, "executed");
  assert.deepEqual(bridge.history.recoverInterrupted(), []);
});
