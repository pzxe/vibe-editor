// The whole chain except Premiere itself: the real bridge, the real executor session and the
// real-Premiere adapter, with the stand-in from fake-premiere.ts where Premiere would be.
// It shows that what the adapter reports is accepted by the bridge as it is, that the panel's
// connecting both halves with the key works, and that a plan approved in the interface is carried out, verified,
// recorded, undone and rolled back through the adapter.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import WebSocket from "ws";
import { startBridge } from "@vibe/bridge";
import type { Bridge } from "@vibe/bridge";
import { createLogger } from "@vibe/bridge/logger";
import { ExecutorSession } from "@vibe/executor-core";
import { clientMessage, parseServerMessage } from "@vibe/protocol";
import type { HistoryRecord, Operation, ProjectSnapshot, ServerMessage } from "@vibe/protocol";
import { BridgeClient } from "@vibe/protocol/client";
import { UxpPremiereAdapter } from "../src/adapter.ts";
import { FakePremiere } from "./fake-premiere.ts";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-panel-test-"));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let bridge: Bridge;
let stop: () => Promise<void> = async () => {};

before(async () => {
  bridge = await startBridge({ host: "127.0.0.1", port: 0, dataDir, uiDir: dataDir, allowedOrigins: [], authTimeoutMs: 500, commandTimeoutMs: 2000, planTimeoutMs: 5000, logToConsole: false }, createLogger({ console: false }));
});
after(async () => {
  await stop();
  await bridge.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test("the panel pairs with one code, is accepted as real Premiere, and an approved plan runs through it", async () => {
  const world = new FakePremiere();
  world.open("Main");
  world.clip("video", 0, "A.mp4", 0, 10, 2);
  world.clip("video", 0, "B.mp4", 10, 20);
  world.clip("audio", 0, "A.mp4", 0, 10, 2);
  world.active!.track("video", 1);

  // exactly the request the panel sends
  const paired = (await (
    await fetch(`http://127.0.0.1:${bridge.port}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: bridge.key, role: "executor", name: "Premiere panel", withUi: true }) })
  ).json()) as { token: string; uiToken: string };

  const adapter = new UxpPremiereAdapter(world.api(), { premiere: "26.5.1", uxp: "8.1" });
  await adapter.prepare();
  const client: BridgeClient = new BridgeClient({ url: `ws://127.0.0.1:${bridge.port}/ws`, token: paired.token, onMessage: (m) => void session.onMessage(m), onAuthenticated: () => session.onConnected() });
  const session = new ExecutorSession({ adapter, send: (m) => client.send(m), playheadPollMs: 50, debounceMs: 30 });
  client.start();

  const socket = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`);
  const messages: ServerMessage[] = [];
  socket.on("message", (data) => {
    const message = parseServerMessage(data.toString());
    if (message) messages.push(message);
  });
  await new Promise<void>((resolve, reject) => (socket.once("open", () => resolve()), socket.once("error", reject)));
  stop = async () => {
    session.stop();
    client.stop();
    socket.close();
    await sleep(50);
  };
  const wait = async <T extends ServerMessage["type"]>(type: T, match: (m: Extract<ServerMessage, { type: T }>) => boolean, from = 0) => {
    for (let i = 0; i < 500; i++) {
      const found = messages.slice(from).find((m) => m.type === type && match(m as Extract<ServerMessage, { type: T }>));
      if (found) return found as Extract<ServerMessage, { type: T }>;
      await sleep(10);
    }
    throw new Error(`timed out waiting for ${type}; saw ${messages.slice(from).map((m) => (m.type === "error" ? `error(${m.payload.message})` : m.type)).join(",")}`);
  };
  const latest = () => (messages.filter((m) => m.type === "snapshot").at(-1) as Extract<ServerMessage, { type: "snapshot" }>).payload.snapshot as ProjectSnapshot;
  const clip = (name: string, kind: "videoTracks" | "audioTracks" = "videoTracks", nth = 0) => latest().sequence![kind].flatMap((t) => t.clips).filter((c) => c.name === name)[nth]!;
  const act = async (send: () => void): Promise<HistoryRecord> => {
    await sleep(150); // let the snapshot that follows the last change settle
    const from = messages.length;
    const known = new Set(bridge.history.recent(200).map((r) => r.id));
    send();
    const message = await wait("history", (m) => m.payload.records.some((r) => !known.has(r.id)), from);
    await wait("snapshot", (m) => !m.payload.dirty, from);
    return message.payload.records.find((r) => !known.has(r.id))!;
  };
  const run = async (title: string, operations: Operation[]): Promise<HistoryRecord> => {
    await sleep(150);
    const from = messages.length;
    socket.send(JSON.stringify(clientMessage("ui.plan.propose", { title, operations })));
    const plan = (await wait("plans", (m) => m.payload.plans.some((p) => p.title === title), from)).payload.plans.find((p) => p.title === title)!;
    assert.deepEqual(plan.operations.map((o) => o.issue), operations.map(() => null));
    return act(() => socket.send(JSON.stringify(clientMessage("ui.plan.decide", { planId: plan.id, revision: plan.revision, decision: "approve", checkpoint: true }))));
  };

  socket.send(JSON.stringify(clientMessage("auth", { token: paired.uiToken })));
  await wait("auth.ok", () => true);
  // The bridge validates every snapshot against the protocol: arriving here means the adapter's description was accepted.
  await wait("snapshot", (m) => m.payload.snapshot?.sequence != null && !m.payload.dirty);
  const executor = bridge.state().executor!;
  assert.equal(executor.host.app, "premierepro");
  assert.equal(executor.capabilities.simulated, false);
  assert.equal(executor.capabilities.features["plan.execute"], true);
  assert.equal(latest().sequence!.videoTracks[0]!.clips[0]!.effects![0]!.matchName, "AE.ADBE Motion");

  const record = await run("Cut and dress", [
    { type: "clip.split", clipId: clip("B.mp4").id, at: 14 },
    { type: "clip.move", clipId: clip("A.mp4", "audioTracks").id, start: 30 },
    { type: "effect.add", clipId: clip("A.mp4").id, matchName: "AE.ADBE Gaussian Blur 2" },
    { type: "marker.add", name: "Cut", start: 14, duration: 0, markerType: "Comment" },
  ]);
  assert.equal(record.status, "executed", JSON.stringify(record.operations));
  assert.deepEqual(record.operations.map((o) => o.verified), [true, true, true, true]);
  assert.ok(record.checkpoint, "a checkpoint was saved first");
  assert.deepEqual(latest().sequence!.videoTracks[0]!.clips.map((c) => [c.start, c.end]), [[0, 10], [10, 14], [14, 20]]);
  assert.equal(world.sequences.length, 2, "the checkpoint is a second sequence in the project");

  // Undo of a simple change: the bridge sends the inverse through the same adapter.
  const moved = await run("Shift B", [{ type: "clip.move", clipId: clip("A.mp4", "audioTracks").id, start: 40 }]);
  assert.equal(moved.status, "executed");
  const undone = await act(() => socket.send(JSON.stringify(clientMessage("ui.history.undo", { recordId: moved.id }))));
  assert.equal(undone.kind, "undo");
  assert.equal(undone.status, "executed", JSON.stringify(undone.operations));
  assert.equal(clip("A.mp4", "audioTracks").start, 30);

  // Roll back to the checkpoint taken before the first plan.
  const rolled = await act(() => socket.send(JSON.stringify(clientMessage("ui.history.rollback", { recordId: record.id }))));
  assert.equal(rolled.kind, "rollback");
  assert.equal(rolled.status, "executed", rolled.note ?? "");
  assert.equal(latest().sequence!.name, "Main (restored)");
  assert.deepEqual(latest().sequence!.videoTracks[0]!.clips.map((c) => [c.start, c.end]), [[0, 10], [10, 20]]);
});
