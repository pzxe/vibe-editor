// End-to-end sync: simulated Premiere → executor session → real bridge → a UI client.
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
import { allClips, clientMessage, parseServerMessage } from "@vibe/protocol";
import type { ClientMessage, ProjectSnapshot, SequenceSnapshot, ServerMessage } from "@vibe/protocol";
import { BridgeClient } from "@vibe/protocol/client";
import { SimulatedPremiere, demoSequence } from "../src/model.ts";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-sync-test-"));
let bridge: Bridge;
const cleanup: Array<() => void | Promise<void>> = [];

before(async () => {
  bridge = await startBridge(
    { host: "127.0.0.1", port: 0, dataDir, uiDir: dataDir, allowedOrigins: [], authTimeoutMs: 500, commandTimeoutMs: 300, planTimeoutMs: 2000, logToConsole: false },
    createLogger({ console: false })
  );
});
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
  // let the bridge process the disconnects before the next test
  for (let i = 0; i < 50 && bridge.state().executor !== null; i++) await sleep(20);
});
after(async () => {
  await bridge.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function tokenFor(role: "ui" | "executor"): Promise<string> {
  const res = await fetch(`http://127.0.0.1:${bridge.port}/connect`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key: bridge.key, role, name: `test-${role}` }),
  });
  return ((await res.json()) as { token: string }).token;
}

/** Raw authenticated socket that records messages. */
async function rawClient(role: "ui" | "executor") {
  const token = await tokenFor(role);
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
  const api = {
    socket,
    messages,
    send: (message: ClientMessage) => socket.send(JSON.stringify(message)),
    /** Waits for a message matching the predicate, looking only at messages after `from`. */
    async wait<T extends ServerMessage["type"]>(type: T, match: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true, from = 0, ms = 2000) {
      const deadline = Date.now() + ms;
      for (;;) {
        const found = messages.slice(from).find((m) => m.type === type && match(m as Extract<ServerMessage, { type: T }>));
        if (found) return found as Extract<ServerMessage, { type: T }>;
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${type}; saw: ${messages.slice(from).map((m) => m.type).join(",")}`);
        await sleep(10);
      }
    },
    latestSnapshot(): ProjectSnapshot | null {
      const all = messages.filter((m) => m.type === "snapshot");
      const last = all[all.length - 1];
      return last && last.type === "snapshot" ? last.payload.snapshot : null;
    },
  };
  api.send(clientMessage("auth", { token }));
  await api.wait("auth.ok");
  cleanup.push(() => new Promise<void>((resolve) => (socket.readyState === socket.CLOSED ? resolve() : (socket.once("close", () => resolve()), socket.close()))));
  return api;
}

/** Simulated Premiere connected through the same session class the real panel will use. */
async function connectPremiere(premiere: SimulatedPremiere, options: { heartbeatMs?: number } = {}) {
  const token = await tokenFor("executor");
  const client: BridgeClient = new BridgeClient({
    url: `ws://127.0.0.1:${bridge.port}/ws`,
    token,
    onMessage: (m) => void session.onMessage(m),
    onAuthenticated: () => session.onConnected(),
  });
  const session = new ExecutorSession({ adapter: premiere, send: (m) => client.send(m), playheadPollMs: 20, heartbeatMs: options.heartbeatMs ?? 1000, debounceMs: 40 });
  client.start();
  cleanup.push(() => {
    session.stop();
    client.stop();
    premiere.pause();
  });
  for (let i = 0; i < 100 && bridge.state().executor === null; i++) await sleep(20);
  return { client, session };
}

const clipsOf = (snapshot: ProjectSnapshot | null) => (snapshot?.sequence ? allClips(snapshot.sequence) : []);

test("a UI client receives the sequence exactly as Premiere holds it", async () => {
  const premiere = new SimulatedPremiere();
  await connectPremiere(premiere);
  const ui = await rawClient("ui");
  const message = await ui.wait("snapshot", (m) => m.payload.snapshot !== null);
  const snapshot = message.payload.snapshot!;
  assert.equal(snapshot.version, 1);
  assert.equal(message.payload.dirty, false);
  assert.equal(snapshot.sequence?.name, "Demo Sequence");
  assert.deepEqual(
    clipsOf(snapshot).map((c) => [c.id, c.start, c.end]),
    premiere.clips().map((c) => [c.id, c.start, c.end])
  );
});

test("an edit in Premiere marks the snapshot out of date, then delivers the new one", async () => {
  const premiere = new SimulatedPremiere();
  await connectPremiere(premiere);
  const ui = await rawClient("ui");
  await ui.wait("snapshot", (m) => m.payload.snapshot?.version === 1);
  const from = ui.messages.length;
  const target = premiere.clips()[1]!;

  premiere.moveClip(target.id, 30);

  const dirty = await ui.wait("snapshot", (m) => m.payload.dirty, from);
  assert.equal(dirty.payload.snapshot?.version, 1, "the old snapshot is still shown, flagged out of date");
  const fresh = await ui.wait("snapshot", (m) => m.payload.snapshot?.version === 2, from);
  assert.equal(fresh.payload.dirty, false);
  assert.equal(clipsOf(fresh.payload.snapshot).find((c) => c.id === target.id)?.start, 30);
});

test("a burst of edits is folded into few snapshots and ends on the true state", async () => {
  const premiere = new SimulatedPremiere({ readDelayMs: 15 });
  await connectPremiere(premiere);
  const ui = await rawClient("ui");
  await ui.wait("snapshot", (m) => m.payload.snapshot?.version === 1);
  const target = premiere.clips()[0]!;

  for (let i = 1; i <= 25; i++) {
    premiere.moveClip(target.id, i);
    await sleep(4);
  }
  await ui.wait("snapshot", (m) => !m.payload.dirty && clipsOf(m.payload.snapshot).find((c) => c.id === target.id)?.start === 25);
  await sleep(150);
  const final = ui.latestSnapshot()!;
  assert.equal(clipsOf(final).find((c) => c.id === target.id)?.start, 25);
  assert.ok(final.version <= 8, `25 edits produced ${final.version - 1} re-reads`);
});

test("clicking the mini timeline moves the real playhead, and the new position comes back", async () => {
  const premiere = new SimulatedPremiere();
  await connectPremiere(premiere);
  const ui = await rawClient("ui");
  await ui.wait("snapshot", (m) => m.payload.snapshot !== null);

  ui.send(clientMessage("ui.navigate", { seconds: 42.5 }));
  await ui.wait("playhead", (m) => m.payload.seconds === 42.5);
  assert.equal(await premiere.getPlayhead(), 42.5);

  ui.send(clientMessage("ui.navigate", { seconds: 99999 }));
  await ui.wait("playhead", (m) => m.payload.seconds === 124);
  assert.equal(await premiere.getPlayhead(), 124, "clamped to the end of the sequence");
});

test("playback in Premiere is followed by polling", async () => {
  const premiere = new SimulatedPremiere();
  await connectPremiere(premiere);
  const ui = await rawClient("ui");
  await ui.wait("snapshot", (m) => m.payload.snapshot !== null);
  const from = ui.messages.length;
  premiere.play();
  await sleep(400);
  premiere.pause();
  const positions = ui.messages.slice(from).flatMap((m) => (m.type === "playhead" ? [m.payload.seconds] : []));
  assert.ok(positions.length >= 5, `only ${positions.length} playhead updates in 400ms`);
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), "positions only move forward");
});

test("the executor sends a heartbeat even when nothing moves", async () => {
  await connectPremiere(new SimulatedPremiere(), { heartbeatMs: 80 });
  const ui = await rawClient("ui");
  await ui.wait("snapshot", (m) => m.payload.snapshot !== null);
  const from = ui.messages.length;
  await sleep(400);
  const beats = ui.messages.slice(from).filter((m) => m.type === "playhead").length;
  assert.ok(beats >= 3, `only ${beats} heartbeats in 400ms`);
});

test("selecting in the mini timeline selects the real clips", async () => {
  const premiere = new SimulatedPremiere();
  await connectPremiere(premiere);
  const ui = await rawClient("ui");
  const first = await ui.wait("snapshot", (m) => m.payload.snapshot !== null);
  const ids = clipsOf(first.payload.snapshot).slice(0, 2).map((c) => c.id);

  ui.send(clientMessage("ui.select", { clipIds: ids, snapshotVersion: first.payload.snapshot!.version }));
  const updated = await ui.wait("snapshot", (m) => clipsOf(m.payload.snapshot).some((c) => c.selected) && !m.payload.dirty);
  assert.deepEqual(clipsOf(updated.payload.snapshot).filter((c) => c.selected).map((c) => c.id), ids);
  assert.deepEqual(premiere.clips().filter((c) => c.selected).map((c) => c.id), ids);
});

test("a selection made against an old snapshot is refused", async () => {
  const premiere = new SimulatedPremiere();
  await connectPremiere(premiere);
  const ui = await rawClient("ui");
  const first = await ui.wait("snapshot", (m) => m.payload.snapshot !== null);
  const victim = premiere.clips()[0]!;
  premiere.removeClip(victim.id);
  await ui.wait("snapshot", (m) => m.payload.snapshot?.version === 2);

  ui.send(clientMessage("ui.select", { clipIds: [victim.id], snapshotVersion: first.payload.snapshot!.version }));
  assert.equal((await ui.wait("error")).payload.code, "stale_snapshot");
  assert.equal(premiere.clips().some((c) => c.selected), false);

  const from = ui.messages.length;
  ui.send(clientMessage("ui.select", { clipIds: [victim.id], snapshotVersion: 2 }));
  assert.equal((await ui.wait("error", () => true, from)).payload.code, "unknown_clip");
});

test("channels cannot send each other's messages", async () => {
  const premiere = new SimulatedPremiere();
  await connectPremiere(premiere);
  const ui = await rawClient("ui");
  const before = (await ui.wait("snapshot", (m) => m.payload.snapshot !== null)).payload.snapshot!;

  // a UI client must not be able to forge what Premiere contains
  ui.send(clientMessage("executor.snapshot", { snapshot: { ...before, version: 999, project: { name: "forged" } } }));
  ui.send(clientMessage("executor.playhead", { seconds: 77 }));
  assert.equal((await ui.wait("error")).payload.code, "forbidden");
  await sleep(100);
  assert.equal(ui.latestSnapshot()?.project.name, "Simulated Project");
  assert.equal(ui.messages.some((m) => m.type === "playhead" && m.payload.seconds === 77), false);
});

test("an executor that does not answer produces a timeout error, not a hang", async () => {
  const silent = await rawClient("executor");
  silent.send(clientMessage("executor.hello", { host: { app: "premierepro-simulated", version: "26.5.1" }, capabilities: { simulated: true, features: {} } }));
  silent.send(clientMessage("executor.snapshot", { snapshot: { version: 1, takenAt: "t", project: { name: "p" }, sequence: demoSequence() } }));
  const ui = await rawClient("ui");
  await ui.wait("snapshot", (m) => m.payload.snapshot !== null);

  ui.send(clientMessage("ui.navigate", { seconds: 5 }));
  await silent.wait("executor.command");
  assert.equal((await ui.wait("error")).payload.code, "command_timeout");

  // out-of-order snapshots from the executor are refused too
  silent.send(clientMessage("executor.snapshot", { snapshot: { version: 1, takenAt: "t", project: { name: "older" }, sequence: null } }));
  assert.equal((await silent.wait("error")).payload.code, "stale_snapshot");
});

test("when Premiere disconnects the UI is told there is no snapshot", async () => {
  const premiere = new SimulatedPremiere();
  const { client, session } = await connectPremiere(premiere);
  const ui = await rawClient("ui");
  await ui.wait("snapshot", (m) => m.payload.snapshot !== null);
  const from = ui.messages.length;
  session.stop();
  client.stop();
  await ui.wait("snapshot", (m) => m.payload.snapshot === null, from);
  ui.send(clientMessage("ui.navigate", { seconds: 1 }));
  assert.equal((await ui.wait("error", () => true, from)).payload.code, "no_sequence");
});

test("closing the sequence in Premiere is reflected", async () => {
  const premiere = new SimulatedPremiere();
  await connectPremiere(premiere);
  const ui = await rawClient("ui");
  await ui.wait("snapshot", (m) => m.payload.snapshot?.sequence != null);
  premiere.closeSequence();
  const closed = await ui.wait("snapshot", (m) => m.payload.snapshot !== null && m.payload.snapshot.sequence === null);
  assert.equal(closed.payload.dirty, false);
});

test("a 500-clip sequence syncs quickly", async () => {
  const big: SequenceSnapshot = demoSequence();
  big.videoTracks = [0, 1, 2, 3, 4].map((t) => ({
    index: t,
    name: `V${t + 1}`,
    muted: false,
    clips: Array.from({ length: 100 }, (_, i) => ({
      id: `v${t}-${i}`,
      name: `Clip ${t}-${i} with a reasonably long file name.mp4`,
      start: i * 6,
      end: i * 6 + 5,
      sourceIn: 0,
      sourceOut: 5,
      speed: 1,
      reversed: false,
      disabled: false,
      selected: false,
      kind: "video" as const,
      mediaPath: `D:/Footage/Project/Day ${t}/Clip ${t}-${i} with a reasonably long file name.mp4`,
    })),
  }));
  big.duration = 600;
  const premiere = new SimulatedPremiere({ sequence: big });
  const started = Date.now();
  await connectPremiere(premiere);
  const ui = await rawClient("ui");
  const message = await ui.wait("snapshot", (m) => m.payload.snapshot !== null);
  assert.ok(clipsOf(message.payload.snapshot).length >= 500);

  const from = ui.messages.length;
  const editAt = Date.now();
  premiere.moveClip("v2-50", 301);
  await ui.wait("snapshot", (m) => !m.payload.dirty && clipsOf(m.payload.snapshot).find((c) => c.id === "v2-50")?.start === 301, from);
  const editMs = Date.now() - editAt;
  assert.ok(editMs < 500, `an edit took ${editMs}ms to appear`);
  assert.ok(Date.now() - started < 3000);
});
