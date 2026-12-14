// The approval pipeline, end to end: interface client → bridge → executor session → simulated Premiere.
// The central claim under test: nothing changes the project unless a person approved it.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, test } from "node:test";
import WebSocket from "ws";
import { startBridge } from "@vibe/bridge";
import type { Bridge } from "@vibe/bridge";
import { createLogger } from "@vibe/bridge/logger";
import { ExecutorSession } from "@vibe/executor-core";
import { PROTOCOL_VERSION, clientMessage, parseServerMessage } from "@vibe/protocol";
import type { ClientMessage, HistoryRecord, Operation, Plan, ServerMessage } from "@vibe/protocol";
import { BridgeClient } from "@vibe/protocol/client";
import { FEATURES_26_5, SimulatedPremiere } from "../src/model.ts";
import type { SimulatedPremiereOptions } from "../src/model.ts";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-approval-test-"));
let bridge: Bridge;
const cleanup: Array<() => void | Promise<void>> = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  bridge = await startBridge(
    { host: "127.0.0.1", port: 0, dataDir, uiDir: dataDir, allowedOrigins: [], authTimeoutMs: 500, commandTimeoutMs: 300, planTimeoutMs: 3000, logToConsole: false },
    createLogger({ console: false })
  );
});
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
  for (let i = 0; i < 50 && bridge.state().executor !== null; i++) await sleep(20);
});
after(async () => {
  await bridge.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function tokenFor(role: "ui" | "executor"): Promise<string> {
  const res = await fetch(`http://127.0.0.1:${bridge.port}/connect`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key: bridge.key, role, name: `test-${role}` }),
  });
  return ((await res.json()) as { token: string }).token;
}

/** Simulated Premiere plus an interface client, both connected and in sync. */
async function setup(options: SimulatedPremiereOptions = {}) {
  const premiere = new SimulatedPremiere(options);
  const executorClient: BridgeClient = new BridgeClient({
    url: `ws://127.0.0.1:${bridge.port}/ws`,
    token: await tokenFor("executor"),
    onMessage: (m) => void session.onMessage(m),
    onAuthenticated: () => session.onConnected(),
  });
  const session = new ExecutorSession({ adapter: premiere, send: (m) => executorClient.send(m), playheadPollMs: 50, debounceMs: 30 });
  executorClient.start();
  cleanup.push(() => {
    session.stop();
    executorClient.stop();
  });

  const socket = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`);
  const messages: ServerMessage[] = [];
  socket.on("message", (data) => {
    const message = parseServerMessage(data.toString());
    if (message) messages.push(message);
  });
  await new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });
  cleanup.push(() => new Promise<void>((resolve) => (socket.readyState === socket.CLOSED ? resolve() : (socket.once("close", () => resolve()), socket.close()))));

  const ui = {
    messages,
    send: (message: ClientMessage) => socket.send(JSON.stringify(message)),
    sendRaw: (value: unknown) => socket.send(JSON.stringify(value)),
    async wait<T extends ServerMessage["type"]>(type: T, match: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true, from = 0, ms = 3000) {
      const deadline = Date.now() + ms;
      for (;;) {
        const found = messages.slice(from).find((m) => m.type === type && match(m as Extract<ServerMessage, { type: T }>));
        if (found) return found as Extract<ServerMessage, { type: T }>;
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${type}; saw: ${messages.slice(from).map((m) => (m.type === "error" ? `error(${m.payload.code})` : m.type)).join(",")}`);
        await sleep(10);
      }
    },
    /** Proposes a plan and returns it as the interface sees it. */
    async propose(operations: Operation[], title = "Test plan"): Promise<Plan> {
      const from = messages.length;
      ui.send(clientMessage("ui.plan.propose", { title, operations }));
      const message = await ui.wait("plans", (m) => m.payload.plans.some((p) => p.title === title), from);
      return message.payload.plans.find((p) => p.title === title)!;
    },
    /** Sends a decision and returns the history record it produced. */
    async decide(plan: Plan, decision: "approve" | "reject", extra: { operationIds?: string[]; checkpoint?: boolean } = {}): Promise<HistoryRecord> {
      const from = messages.length;
      const known = new Set(bridge.history.recent(200).map((r) => r.id));
      ui.send(clientMessage("ui.plan.decide", { planId: plan.id, revision: plan.revision, decision, checkpoint: true, ...extra }));
      const message = await ui.wait("history", (m) => m.payload.records.some((r) => !known.has(r.id)), from);
      return message.payload.records.find((r) => !known.has(r.id))!;
    },
    async expectError(code: string, from: number) {
      const message = await ui.wait("error", () => true, from);
      assert.equal(message.payload.code, code, message.payload.message);
      return message.payload.message;
    },
  };
  ui.send(clientMessage("auth", { token: await tokenFor("ui") }));
  await ui.wait("auth.ok");
  await ui.wait("snapshot", (m) => m.payload.snapshot?.sequence != null && !m.payload.dirty);
  return { premiere, session, executorClient, ui };
}

const state = (premiere: SimulatedPremiere) => JSON.stringify(premiere.clips().map((c) => [c.id, c.start, c.end, c.sourceIn, c.sourceOut, c.disabled]));
const byName = (premiere: SimulatedPremiere, name: string) => premiere.clips().find((c) => c.name === name)!;
/** Lets the selection/snapshot debounce settle so the next decision is not refused as "changing". */
const settle = () => sleep(120);

test("proposing a plan changes nothing and shows the person what it would do", async () => {
  const { premiere, ui } = await setup();
  const before = state(premiere);
  const reaction = byName(premiere, "Reaction cam.mp4");
  const plan = await ui.propose([
    { type: "clip.move", clipId: reaction.id, start: 86 },
    { type: "clip.remove", clipId: byName(premiere, "Title card.mogrt").id },
  ]);
  assert.equal(plan.status, "proposed");
  assert.equal(plan.operations[0]!.description, 'Move "Reaction cam.mp4" on V2 from 00:01:24:00 to 00:01:26:00');
  assert.equal(plan.operations[0]!.destructive, false);
  assert.equal(plan.operations[1]!.destructive, true);
  assert.deepEqual(plan.operations.map((o) => o.issue), [null, null]);
  assert.equal(plan.preview?.videoTracks[1]?.clips.find((c) => c.id === reaction.id)?.start, 86, "the preview shows the predicted result");
  await sleep(150);
  assert.equal(state(premiere), before);
  assert.equal(premiere.appliedCount, 0);
});

test("an approved five-step plan runs, verifies every step and is recorded", async () => {
  const { premiere, ui } = await setup();
  const reaction = byName(premiere, "Reaction cam.mp4");
  const counter = byName(premiere, "Carrot counter.mov");
  const title = byName(premiere, "Title card.mogrt");
  const outro = premiere.clips().find((c) => c.name === "Outro.mp4" && c.kind === "audio")!;
  const plan = await ui.propose(
    [
      { type: "clip.move", clipId: reaction.id, start: 86 },
      { type: "clip.trim", clipId: counter.id, start: 18, end: 78 },
      { type: "clip.setDisabled", clipId: outro.id, disabled: true },
      { type: "marker.add", name: "Reaction", start: 86, duration: 0, markerType: "Comment" },
      { type: "clip.remove", clipId: title.id },
    ],
    "Five steps"
  );
  const record = await ui.decide(plan, "approve");

  assert.equal(record.status, "executed");
  assert.equal(record.kind, "plan");
  assert.equal(record.title, "Five steps");
  assert.equal(record.sequence?.name, "Demo Sequence");
  assert.deepEqual(record.operations.map((o) => [o.result, o.verified, o.approved]), Array(5).fill(["done", true, true]));
  assert.deepEqual(record.operations[0]!.affected, ["Reaction cam.mp4 (V2)"]);
  assert.ok(record.checkpoint, "a checkpoint was saved");
  assert.equal(record.inverse, null, "a plan containing a removal cannot be undone step by step");
  assert.equal(record.note, null);

  assert.equal(byName(premiere, "Reaction cam.mp4").start, 86);
  assert.deepEqual([counter.start, counter.end, counter.sourceIn, counter.sourceOut], [18, 78, 2, 62]);
  assert.equal(premiere.clips().some((c) => c.name === "Title card.mogrt"), false);
  assert.equal(premiere.appliedCount, 5);
  const plans = await ui.wait("plans", (m) => m.payload.plans.length === 0);
  assert.equal(plans.payload.plans.length, 0, "the plan is no longer pending");
  assert.equal(bridge.history.get(record.id)?.status, "executed", "the record is in the history store");
});

test("no message an interface client can send changes the project without a plan decision", async () => {
  const { premiere, ui } = await setup();
  const before = state(premiere);
  const clip = byName(premiere, "Reaction cam.mp4");
  const operation = { type: "clip.move", clipId: clip.id, start: 90 };
  const envelope = { v: PROTOCOL_VERSION, id: "x1" };

  // the command the bridge itself uses is not something a client may send
  let from = ui.messages.length;
  ui.sendRaw({ ...envelope, type: "executor.command", payload: { commandId: "c", command: { name: "plan.execute", planId: "p", baseVersion: 1, approval: { approvedAt: "now", operationIds: ["o"] }, checkpoint: false, checkpointLabel: "", operations: [{ id: "o", operation }] } } });
  await ui.expectError("invalid_message", from);

  // nor may it pose as the executor reporting a result
  from = ui.messages.length;
  ui.send(clientMessage("executor.result", { commandId: "c", ok: true }));
  await ui.expectError("forbidden", from);

  // deciding on a plan that was never proposed
  from = ui.messages.length;
  ui.send(clientMessage("ui.plan.decide", { planId: "plan-made-up", revision: 1, decision: "approve", checkpoint: true }));
  await ui.expectError("unknown_plan", from);

  // undo and rollback of records that do not exist
  from = ui.messages.length;
  ui.send(clientMessage("ui.history.undo", { recordId: "act-made-up" }));
  await ui.expectError("unknown_record", from);
  from = ui.messages.length;
  ui.send(clientMessage("ui.history.rollback", { recordId: "act-made-up" }));
  await ui.expectError("unknown_record", from);

  await sleep(100);
  assert.equal(premiere.appliedCount, 0);
  assert.equal(state(premiere), before);
});

test("the executor itself refuses a plan that is not fully approved, or that is stale", async () => {
  // Driven directly, as if the bridge had been bypassed or had a bug.
  const premiere = new SimulatedPremiere();
  const sent: ClientMessage[] = [];
  const session = new ExecutorSession({ adapter: premiere, send: (m) => (sent.push(m), true), playheadPollMs: 10_000, debounceMs: 20 });
  session.onConnected();
  cleanup.push(() => session.stop());
  await sleep(50);
  const version = sent.flatMap((m) => (m.type === "executor.snapshot" ? [m.payload.snapshot.version] : [])).at(-1)!;
  const clip = byName(premiere, "Reaction cam.mp4");
  const before = state(premiere);
  const operations = [
    { id: "o1", operation: { type: "clip.move", clipId: clip.id, start: 86 } as Operation },
    { id: "o2", operation: { type: "clip.remove", clipId: clip.id } as Operation },
  ];
  const run = async (command: Record<string, unknown>) => {
    const commandId = `c${sent.length}`;
    await session.onMessage({ v: PROTOCOL_VERSION, id: "m", type: "executor.command", payload: { commandId, command: { name: "plan.execute", planId: "p", checkpoint: false, checkpointLabel: "t", operations, ...command } } } as ServerMessage);
    const result = sent.find((m) => m.type === "executor.result" && m.payload.commandId === commandId);
    assert.ok(result && result.type === "executor.result");
    return result.payload;
  };

  const partial = await run({ baseVersion: version, approval: { approvedAt: "now", operationIds: ["o1"] } });
  assert.equal(partial.ok, false);
  assert.match(partial.error!, /not approved/);

  const none = await run({ baseVersion: version, approval: { approvedAt: "now", operationIds: [] } });
  assert.match(none.error!, /not approved/);

  const stale = await run({ baseVersion: version - 1, approval: { approvedAt: "now", operationIds: ["o1", "o2"] } });
  assert.match(stale.error!, /timeline changed/);

  assert.equal(premiere.appliedCount, 0);
  assert.equal(state(premiere), before);

  const good = await run({ baseVersion: version, approval: { approvedAt: "now", operationIds: ["o1", "o2"] } });
  assert.equal(good.ok, true, "the same plan runs once it is fully approved and current");
  assert.equal(premiere.appliedCount, 2);
});

test("a slow edit sends no half-finished timeline, only the finished one", async () => {
  const premiere = new SimulatedPremiere();
  const apply = premiere.apply.bind(premiere);
  premiere.apply = async (...args: Parameters<typeof apply>) => {
    const done = await apply(...args);
    await sleep(60); // longer than the debounce, as in Premiere itself
    return done;
  };
  const sent: ClientMessage[] = [];
  const session = new ExecutorSession({ adapter: premiere, send: (m) => (sent.push(m), true), playheadPollMs: 10_000, debounceMs: 20 });
  session.onConnected();
  cleanup.push(() => session.stop());
  await sleep(50);
  const versions = () => sent.flatMap((m) => (m.type === "executor.snapshot" ? [m.payload.snapshot.version] : []));
  const before = versions().length;
  const clip = byName(premiere, "Reaction cam.mp4");
  const operations = [86, 87, 88].map((start, i) => ({ id: `o${i}`, operation: { type: "clip.move", clipId: clip.id, start } as Operation }));
  await session.onMessage({
    v: 1, type: "executor.command",
    payload: { commandId: "c1", command: { name: "plan.execute", operations, baseVersion: versions().at(-1)!, checkpoint: false, checkpointLabel: "x", approval: { approvedAt: "now", operationIds: ["o0", "o1", "o2"] } } },
  } as never);
  await sleep(100);
  const result = sent.find((m) => m.type === "executor.result");
  assert.equal(result?.type === "executor.result" && result.payload.ok, true);
  assert.equal(versions().length, before + 1);
});

test("the executor itself refuses a removal, or a missing checkpoint, under a policy approval", async () => {
  // "policy" is the standing rule that lets Claude apply ordinary edits. Even if the bridge got this
  // wrong, the executor will not remove anything, or work without a checkpoint, on that basis.
  const premiere = new SimulatedPremiere();
  const sent: ClientMessage[] = [];
  const session = new ExecutorSession({ adapter: premiere, send: (m) => (sent.push(m), true), playheadPollMs: 10_000, debounceMs: 20 });
  session.onConnected();
  cleanup.push(() => session.stop());
  await sleep(50);
  const version = sent.flatMap((m) => (m.type === "executor.snapshot" ? [m.payload.snapshot.version] : [])).at(-1)!;
  const clip = byName(premiere, "Reaction cam.mp4");
  const before = state(premiere);
  const run = async (operation: Operation, extra: Record<string, unknown>) => {
    const commandId = `c${sent.length}`;
    const command = { name: "plan.execute", planId: "p", baseVersion: version, checkpointLabel: "t", operations: [{ id: "o1", operation }], approval: { approvedAt: "now", by: "policy", operationIds: ["o1"] }, ...extra };
    await session.onMessage({ v: PROTOCOL_VERSION, id: "m", type: "executor.command", payload: { commandId, command } } as ServerMessage);
    const result = sent.find((m) => m.type === "executor.result" && m.payload.commandId === commandId);
    assert.ok(result && result.type === "executor.result");
    return result.payload;
  };

  const removal = await run({ type: "clip.remove", clipId: clip.id }, { checkpoint: true });
  assert.equal(removal.ok, false);
  assert.match(removal.error!, /person's own confirmation/);

  const unsaved = await run({ type: "clip.move", clipId: clip.id, start: 86 }, { checkpoint: false });
  assert.equal(unsaved.ok, false);
  assert.match(unsaved.error!, /checkpoint/);

  assert.equal(premiere.appliedCount, 0);
  assert.equal(state(premiere), before);

  const ordinary = await run({ type: "clip.move", clipId: clip.id, start: 86 }, { checkpoint: true });
  assert.equal(ordinary.ok, true, "an ordinary edit with a checkpoint runs under the policy");
  assert.equal(premiere.appliedCount, 1);
});

test("a decision on a plan the timeline has moved under is refused", async () => {
  const { premiere, ui } = await setup();
  const clip = byName(premiere, "Reaction cam.mp4");
  const plan = await ui.propose([{ type: "clip.move", clipId: clip.id, start: 86 }]);

  // someone edits in Premiere while the plan is waiting
  let from = ui.messages.length;
  premiere.moveClip(byName(premiere, "Title card.mogrt").id, 2);
  const updated = await ui.wait("plans", (m) => (m.payload.plans[0]?.revision ?? 0) > plan.revision, from);
  await settle();

  from = ui.messages.length;
  ui.send(clientMessage("ui.plan.decide", { planId: plan.id, revision: plan.revision, decision: "approve", checkpoint: true }));
  await ui.expectError("stale_plan", from);
  assert.equal(premiere.appliedCount, 0);

  // after reviewing the updated plan the same approval goes through
  const record = await ui.decide(updated.payload.plans[0]!, "approve");
  assert.equal(record.status, "executed");
  assert.equal(clip.start, 86);
});

test("a plan that becomes impossible says why, and cannot be approved", async () => {
  const { premiere, ui } = await setup();
  const clip = byName(premiere, "Reaction cam.mp4");
  const plan = await ui.propose([{ type: "clip.move", clipId: clip.id, start: 86 }]);
  const from = ui.messages.length;
  premiere.removeClip(clip.id);
  const updated = (await ui.wait("plans", (m) => m.payload.plans[0]?.operations[0]?.issue != null, from)).payload.plans[0]!;
  assert.match(updated.operations[0]!.issue!, /no longer on the timeline/);
  await settle();
  const errorFrom = ui.messages.length;
  ui.send(clientMessage("ui.plan.decide", { planId: updated.id, revision: updated.revision, decision: "approve", checkpoint: true }));
  assert.match(await ui.expectError("invalid_plan", errorFrom), /no longer on the timeline/);
  assert.equal(premiere.appliedCount, 0);
});

test("an invalid plan is shown with its problem and is refused on approval", async () => {
  const { premiere, ui } = await setup();
  const farm = premiere.clips().find((c) => c.name === "Gameplay farm.mp4" && c.kind === "video")!;
  const plan = await ui.propose([{ type: "clip.move", clipId: farm.id, start: 5 }]);
  assert.match(plan.operations[0]!.issue!, /overlap "Gameplay intro.mp4" on V1/);
  const from = ui.messages.length;
  ui.send(clientMessage("ui.plan.decide", { planId: plan.id, revision: plan.revision, decision: "approve", checkpoint: true }));
  await ui.expectError("invalid_plan", from);
  assert.equal(premiere.appliedCount, 0);
});

test("approve selected: dependencies are enforced, unselected steps do not run", async () => {
  const { premiere, ui } = await setup();
  const reaction = byName(premiere, "Reaction cam.mp4");
  const title = byName(premiere, "Title card.mogrt");
  const plan = await ui.propose([
    { type: "clip.move", clipId: reaction.id, start: 86 },
    { type: "clip.trim", clipId: reaction.id, start: 86, end: 90 },
    { type: "clip.setDisabled", clipId: title.id, disabled: true },
  ]);
  const [move, trim, disable] = plan.operations.map((o) => o.id) as [string, string, string];
  assert.deepEqual(plan.operations[1]!.dependsOn, [move], "the trim depends on the move of the same clip");

  let from = ui.messages.length;
  ui.send(clientMessage("ui.plan.decide", { planId: plan.id, revision: plan.revision, decision: "approve", operationIds: [trim], checkpoint: false }));
  assert.match(await ui.expectError("missing_dependency", from), /Move "Reaction cam.mp4"/);
  from = ui.messages.length;
  ui.send(clientMessage("ui.plan.decide", { planId: plan.id, revision: plan.revision, decision: "approve", operationIds: [], checkpoint: false }));
  await ui.expectError("nothing_selected", from);
  assert.equal(premiere.appliedCount, 0);

  const record = await ui.decide(plan, "approve", { operationIds: [move, disable], checkpoint: false });
  assert.equal(record.status, "executed");
  assert.deepEqual(record.operations.map((o) => [o.approved, o.result]), [[true, "done"], [false, "not_run"], [true, "done"]]);
  assert.equal(record.checkpoint, null, "no checkpoint when none was asked for and nothing is destructive");
  assert.deepEqual([reaction.start, reaction.end, title.disabled], [86, 98, true]);
  assert.equal(premiere.appliedCount, 2);
});

test("a destructive plan always gets a checkpoint, and rollback restores the sequence", async () => {
  const { premiere, ui } = await setup();
  const before = state(premiere);
  const plan = await ui.propose([
    { type: "clip.remove", clipId: byName(premiere, "Title card.mogrt").id },
    { type: "clip.remove", clipId: byName(premiere, "Music bed.wav").id },
  ]);
  const record = await ui.decide(plan, "approve", { checkpoint: false }); // asked for none; destructive forces one
  assert.equal(record.status, "executed");
  assert.ok(record.checkpoint);
  assert.match(record.checkpoint.name, /Demo Sequence · checkpoint/);
  assert.notEqual(state(premiere), before);

  // step-by-step undo is not possible for removals
  let from = ui.messages.length;
  ui.send(clientMessage("ui.history.undo", { recordId: record.id }));
  await ui.expectError("no_inverse", from);

  await settle();
  from = ui.messages.length;
  ui.send(clientMessage("ui.history.rollback", { recordId: record.id }));
  const rolled = (await ui.wait("history", (m) => m.payload.records.some((r) => r.kind === "rollback" && r.target === record.id), from)).payload.records;
  assert.equal(rolled.find((r) => r.kind === "rollback")!.status, "executed");
  assert.ok(rolled.find((r) => r.id === record.id)!.rolledBackBy, "the original record is linked to its rollback");
  assert.equal(state(premiere), before, "the sequence is back to how it was");

  from = ui.messages.length;
  ui.send(clientMessage("ui.history.rollback", { recordId: record.id }));
  await ui.expectError("already_reversed", from);
});

test("undo runs the inverse operations and restores the sequence", async () => {
  const { premiere, ui } = await setup();
  const before = state(premiere);
  const markersBefore = JSON.stringify((await premiere.readSnapshot()).sequence!.markers);
  const reaction = byName(premiere, "Reaction cam.mp4");
  const plan = await ui.propose([
    { type: "clip.move", clipId: reaction.id, start: 86, trackIndex: 2 }, // V2 → V3
    { type: "clip.trim", clipId: reaction.id, start: 87, end: 94 },
    { type: "clip.setDisabled", clipId: byName(premiere, "Music bed.wav").id, disabled: true },
    { type: "marker.add", name: "Temp", start: 50, duration: 0, markerType: "Comment" },
    { type: "marker.remove", name: "Last carrot", start: 80 },
  ]);
  const record = await ui.decide(plan, "approve", { checkpoint: false });
  assert.equal(record.status, "executed");
  assert.equal(record.inverse?.length, 5);
  assert.notEqual(state(premiere), before);

  await settle();
  let from = ui.messages.length;
  ui.send(clientMessage("ui.history.undo", { recordId: record.id }));
  const records = (await ui.wait("history", (m) => m.payload.records.some((r) => r.kind === "undo" && r.target === record.id) && m.payload.records.some((r) => r.id === record.id && r.undoneBy !== null), from)).payload.records;
  const undo = records.find((r) => r.kind === "undo")!;
  assert.equal(undo.status, "executed");
  assert.equal(undo.source, "user");
  assert.deepEqual(undo.operations.map((o) => o.verified), Array(5).fill(true));
  assert.equal(state(premiere), before);
  assert.equal(JSON.stringify((await premiere.readSnapshot()).sequence!.markers), markersBefore);

  from = ui.messages.length;
  ui.send(clientMessage("ui.history.undo", { recordId: record.id }));
  await ui.expectError("already_reversed", from);
});

test("undo is refused when the timeline has changed underneath it", async () => {
  const { premiere, ui } = await setup();
  const reaction = byName(premiere, "Reaction cam.mp4");
  const record = await ui.decide(await ui.propose([{ type: "clip.move", clipId: reaction.id, start: 100 }]), "approve", { checkpoint: false });
  assert.equal(record.status, "executed");
  // someone puts another clip where the reaction cam used to be
  premiere.moveClip(byName(premiere, "Carrot counter.mov").id, 30);
  await settle();
  const applied = premiere.appliedCount;
  const from = ui.messages.length;
  ui.send(clientMessage("ui.history.undo", { recordId: record.id }));
  assert.match(await ui.expectError("stale_plan", from), /timeline has changed since then/);
  assert.equal(premiere.appliedCount, applied);
  assert.equal(reaction.start, 100);
});

test("a step that fails stops the plan and is reported; earlier steps stay and are undoable", async () => {
  const { premiere, ui } = await setup({ faults: { fail: ["clip.trim"] } });
  const reaction = byName(premiere, "Reaction cam.mp4");
  const plan = await ui.propose([
    { type: "clip.setDisabled", clipId: byName(premiere, "Music bed.wav").id, disabled: true },
    { type: "clip.trim", clipId: reaction.id, start: 85, end: 90 },
    { type: "marker.add", name: "Never", start: 1, duration: 0, markerType: "Comment" },
  ]);
  const record = await ui.decide(plan, "approve", { checkpoint: false });
  assert.equal(record.status, "partial");
  assert.deepEqual(record.operations.map((o) => o.result), ["done", "failed", "skipped"]);
  assert.match(record.operations[1]!.error!, /Simulated failure/);
  assert.match(record.note!, /Stopped at the first step that failed/);
  assert.equal(byName(premiere, "Music bed.wav").disabled, true, "the first step was applied");
  assert.equal(record.inverse?.length, 1, "what did run can be undone");
  const notice = await ui.wait("notice", (m) => /problems/.test(m.payload.message));
  assert.match(notice.payload.message, /Finished with problems/);
});

test("when Premiere reports success but did something else, verification says so", async () => {
  const { premiere, ui } = await setup({ faults: { ignore: ["clip.move"] } });
  const reaction = byName(premiere, "Reaction cam.mp4");
  const record = await ui.decide(await ui.propose([{ type: "clip.move", clipId: reaction.id, start: 86 }]), "approve", { checkpoint: false });
  assert.equal(record.operations[0]!.result, "done");
  assert.equal(record.operations[0]!.verified, false);
  assert.match(record.operations[0]!.mismatches.join(" "), /Start is 00:01:24:00, expected 00:01:26:00/);
  assert.match(record.note!, /1 step did not end up as expected/);
});

test("rejecting records the decision and changes nothing", async () => {
  const { premiere, ui } = await setup();
  const plan = await ui.propose([{ type: "clip.remove", clipId: byName(premiere, "Music bed.wav").id }], "Remove the music");
  const record = await ui.decide(plan, "reject");
  assert.equal(record.status, "rejected");
  assert.deepEqual(record.operations.map((o) => [o.approved, o.result]), [[false, "not_run"]]);
  assert.equal(premiere.appliedCount, 0);
  assert.equal((await ui.wait("plans", (m) => m.payload.plans.length === 0)).payload.plans.length, 0);
});

test("editing a step changes what is approved", async () => {
  const { premiere, ui } = await setup();
  const reaction = byName(premiere, "Reaction cam.mp4");
  const plan = await ui.propose([{ type: "clip.move", clipId: reaction.id, start: 86 }]);
  let from = ui.messages.length;
  ui.send(clientMessage("ui.plan.edit", { planId: plan.id, revision: plan.revision, operationId: plan.operations[0]!.id, operation: { type: "clip.move", clipId: reaction.id, start: 88 } }));
  const edited = (await ui.wait("plans", (m) => (m.payload.plans[0]?.revision ?? 0) > plan.revision, from)).payload.plans[0]!;
  assert.match(edited.operations[0]!.description, /to 00:01:28:00/);

  from = ui.messages.length;
  ui.send(clientMessage("ui.plan.edit", { planId: edited.id, revision: edited.revision, operationId: edited.operations[0]!.id, operation: { type: "clip.remove", clipId: reaction.id } }));
  await ui.expectError("invalid_edit", from);

  from = ui.messages.length;
  ui.send(clientMessage("ui.plan.decide", { planId: plan.id, revision: plan.revision, decision: "approve", checkpoint: false }));
  await ui.expectError("stale_plan", from); // the revision from before the edit

  const record = await ui.decide(edited, "approve", { checkpoint: false });
  assert.equal(record.status, "executed");
  assert.equal(reaction.start, 88);
});

test("editing tools are unavailable, and plans refused, when Premiere cannot run them", async () => {
  const { premiere, ui } = await setup({ features: { ...FEATURES_26_5, "plan.execute": false } });
  const tools = (await ui.wait("tools", (m) => m.payload.tools.some((t) => t.name === "sequence.read" && t.available))).payload.tools;
  assert.equal(tools.find((t) => t.name === "clip.move")?.available, false);
  assert.deepEqual(tools.find((t) => t.name === "clip.move")?.missing, ["plan.execute"]);
  assert.equal(tools.filter((t) => t.class === "mutate" || t.class === "destructive").some((t) => t.engineCallable), false);

  const plan = await ui.propose([{ type: "clip.move", clipId: byName(premiere, "Reaction cam.mp4").id, start: 86 }]);
  assert.match(plan.operations[0]!.issue!, /not available in this version/);
  const from = ui.messages.length;
  ui.send(clientMessage("ui.plan.decide", { planId: plan.id, revision: plan.revision, decision: "approve", checkpoint: false }));
  await ui.expectError("unavailable", from);
  assert.equal(premiere.appliedCount, 0);
});

test("waiting plans are dropped when Premiere disconnects", async () => {
  const { premiere, session, executorClient, ui } = await setup();
  await ui.propose([{ type: "clip.setDisabled", clipId: byName(premiere, "Music bed.wav").id, disabled: true }]);
  assert.equal(bridge.plans.pending().length, 1);
  const from = ui.messages.length;
  session.stop();
  executorClient.stop();
  await ui.wait("plans", (m) => m.payload.plans.length === 0, from);
  assert.equal(bridge.plans.pending().length, 0);
});
