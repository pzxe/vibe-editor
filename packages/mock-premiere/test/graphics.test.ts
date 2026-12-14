// Graphics end to end, with the real renderer: a message → Claude's tools → a rendered video
// with transparency → a clip on the simulated timeline → a preview in the chat.
// The model's side is a recorded script. Skipped when there is no browser or no FFmpeg.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, test } from "node:test";
import WebSocket from "ws";
import { startBridge } from "@vibe/bridge";
import type { Bridge } from "@vibe/bridge";
import { loadConfig } from "@vibe/bridge/config";
import { ClaudeApiEngine } from "@vibe/bridge/engines";
import { lastToolResults, scripted } from "@vibe/bridge/engines/testing";
import type { ScriptedResponse } from "@vibe/bridge/engines/testing";
import { createLogger } from "@vibe/bridge/logger";
import { findFfmpeg } from "@vibe/bridge/media";
import { MemorySecretStore } from "@vibe/bridge/secrets";
import { ExecutorSession } from "@vibe/executor-core";
import { clientMessage, parseServerMessage } from "@vibe/protocol";
import type { ChatState, ClientMessage, ServerMessage } from "@vibe/protocol";
import { BridgeClient } from "@vibe/protocol/client";
import { SimulatedPremiere } from "../src/model.ts";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-graphics-e2e-"));
const log = createLogger({ console: false });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const graphicsConfig = loadConfig().graphics;
const real = { skip: graphicsConfig?.browser && findFfmpeg() ? false : "needs Chrome or Edge, and FFmpeg" };
let bridge: Bridge;
const cleanup: Array<() => void | Promise<void>> = [];

type Params = Parameters<ReturnType<typeof scripted>["streamer"]>[0];
const steps: Array<ScriptedResponse | ((params: Params) => ScriptedResponse)> = [];
const script = scripted(
  Array.from({ length: 30 }, () => (params: Params) => {
    const step = steps.shift();
    if (!step) throw new Error("the test did not script this request");
    return typeof step === "function" ? step(params) : step;
  }),
);

before(async () => {
  bridge = await startBridge({ host: "127.0.0.1", port: 0, dataDir, uiDir: dataDir, allowedOrigins: [], authTimeoutMs: 500, commandTimeoutMs: 300, planTimeoutMs: 3000, logToConsole: false, graphics: graphicsConfig }, log, {
    secrets: new MemorySecretStore(),
    engines: (apiKey) => [new ClaudeApiEngine({ apiKey, log, streamer: script.streamer })],
  });
});
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
  for (let i = 0; i < 50 && bridge.state().executor !== null; i++) await sleep(20);
  bridge.chat.clear();
  steps.length = 0;
});
after(async () => {
  await bridge.stop();
  await sleep(300); // the browser lets go of its files
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function tokenFor(role: "ui" | "executor"): Promise<string> {
  const res = await fetch(`http://127.0.0.1:${bridge.port}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: bridge.key, role, name: `test-${role}` }) });
  return ((await res.json()) as { token: string }).token;
}

async function setup() {
  const premiere = new SimulatedPremiere();
  const executorClient: BridgeClient = new BridgeClient({ url: `ws://127.0.0.1:${bridge.port}/ws`, token: await tokenFor("executor"), onMessage: (m) => void session.onMessage(m), onAuthenticated: () => session.onConnected() });
  const session = new ExecutorSession({ adapter: premiere, send: (m) => executorClient.send(m), playheadPollMs: 50, debounceMs: 30 });
  executorClient.start();
  cleanup.push(() => (session.stop(), executorClient.stop()));
  const socket = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`);
  const messages: ServerMessage[] = [];
  socket.on("message", (data) => {
    const message = parseServerMessage(data.toString());
    if (message) messages.push(message);
  });
  await new Promise<void>((resolve, reject) => (socket.once("open", () => resolve()), socket.once("error", reject)));
  cleanup.push(() => new Promise<void>((resolve) => (socket.readyState === socket.CLOSED ? resolve() : (socket.once("close", () => resolve()), socket.close()))));
  const send = (message: ClientMessage) => socket.send(JSON.stringify(message));
  async function wait<T extends ServerMessage["type"]>(type: T, match: (m: Extract<ServerMessage, { type: T }>) => boolean, from: number, ms = 30_000) {
    const deadline = Date.now() + ms;
    for (;;) {
      const found = messages.slice(from).find((m) => m.type === type && match(m as Extract<ServerMessage, { type: T }>));
      if (found) return found as Extract<ServerMessage, { type: T }>;
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${type}`);
      await sleep(10);
    }
  }
  const uiToken = await tokenFor("ui");
  send(clientMessage("auth", { token: uiToken }));
  await wait("snapshot", (m) => m.payload.snapshot?.sequence != null, 0);
  bridge.chat.setKey("sk-ant-test-" + "k".repeat(40));
  bridge.chat.setEngine("claude-api");
  const say = async (text: string): Promise<ChatState> => {
    const from = messages.length;
    send(clientMessage("ui.chat.send", { text, attachments: [] }));
    await wait("chat", (m) => m.payload.busy, from);
    return (await wait("chat", (m) => !m.payload.busy, from)).payload;
  };
  const act = async (message: ClientMessage, until: (chat: ChatState) => boolean): Promise<ChatState> => {
    const from = messages.length;
    send(message);
    return (await wait("chat", (m) => until(m.payload), from)).payload;
  };
  return { premiere, say, act, uiToken };
}

type Item<K extends ChatState["items"][number]["kind"]> = Extract<ChatState["items"][number], { kind: K }>;
const only = <K extends ChatState["items"][number]["kind"]>(chat: ChatState, kind: K) => chat.items.filter((i): i is Item<K> => i.kind === kind);
type Body = { snapshotVersion: number; tracks: Array<{ kind: string; trackIndex: number; clips: Array<{ clipId: string; name: string; graphicId?: string }> }> };

test("a counter from 5 to 0 that ticks at given moments is rendered, previewed, placed, then changed and replaced", real, async () => {
  const { premiere, say, act, uiToken } = await setup();
  const v3 = () => premiere.clips().filter((c) => c.name === "Carrot counter");
  const ticks = [22, 24, 26, 28, 30];
  let firstId = "";
  let sawFrames = 0;

  steps.push(
    { content: [{ type: "tool_use", id: "t1", name: "sequence_read", input: {} }] },
    () => ({ content: [{ type: "tool_use", id: "t2", name: "graphic_create", input: { title: "Carrot counter", template: "counter", settings: { label: "Carrots left", from: 5, eventsAt: ticks, burst: true }, startsAtSeconds: 20, durationSeconds: 12 } }] }),
    (params) => {
      const made = lastToolResults(params)[0]!;
      sawFrames = made.images;
      firstId = String(made.json!.graphicId);
      return { content: [{ type: "tool_use", id: "t3", name: "timeline_edit", input: { title: "Add the carrot counter", snapshotVersion: 1, operations: [{ type: "graphic.place", graphicId: firstId, trackIndex: 2, start: 20 }] } }] };
    },
    { content: [{ type: "text", text: "The counter is on V3 from 20 to 32 seconds." }] },
  );
  const chat = await say("Add a counter from 5 to 0 that ticks at 22, 24, 26, 28 and 30 seconds");
  assert.deepEqual(chat.items.map((i) => i.kind), ["user", "graphic", "edit", "assistant"], "the person sees the preview, then the change, then the reply");
  const card = only(chat, "graphic")[0]!;
  assert.deepEqual([card.graphicId, card.title, card.width, card.height, card.durationSeconds], [firstId, "Carrot counter", 1920, 1080, 12]);
  assert.equal(sawFrames, 1, "Claude was shown frames of what it made");

  // the file: real, the right length, and changing on exactly the frames of the events
  const graphic = bridge.graphics!.get(firstId)!;
  assert.equal(graphic.frames, 360);
  for (const tick of ticks) assert.ok(graphic.changesAt.includes((tick - 20) * 30), `the counter changes on the frame of the event at ${tick} s`);
  assert.ok(!graphic.changesAt.includes(45), "and not in between");
  const file = bridge.graphics!.file(firstId)!;
  assert.ok(fs.statSync(file).size > 100_000);

  // the timeline: one new clip, where it was asked for, showing that file
  assert.deepEqual(v3().map((c) => [c.start, c.end, c.kind, c.mediaPath]), [[20, 32, "graphic", file]]);
  const [edit] = only(chat, "edit");
  assert.deepEqual([edit!.status, edit!.undo], ["applied", "checkpoint"]);
  const record = bridge.history.get(edit!.recordId)!;
  assert.deepEqual([record.approvedBy, record.operations[0]!.verified, record.checkpoint !== null], ["policy", true, true]);

  // the preview the chat plays
  const preview = await fetch(`http://127.0.0.1:${bridge.port}/api/graphics/${firstId}/preview`, { headers: { Authorization: `Bearer ${uiToken}` } });
  assert.equal(preview.status, 200);
  assert.equal(Buffer.from(await preview.arrayBuffer()).subarray(4, 8).toString("latin1"), "ftyp", "an MP4");

  // a change of settings: a new render, swapped in at the same place in one edit
  let secondId = "";
  steps.push(
    { content: [{ type: "tool_use", id: "u1", name: "sequence_read", input: {} }] },
    (params) => {
      const body = lastToolResults(params)[0]!.json as Body;
      const old = body.tracks.flatMap((t) => t.clips).find((c) => c.graphicId === firstId)!;
      assert.equal(old.name, "Carrot counter", "the timeline says which clip is which graphic");
      return { content: [{ type: "tool_use", id: "u2", name: "graphic_create", input: { title: "Carrot counter", basedOn: firstId, settings: { accent: "#ff3333", position: "bottom-left" } } }] };
    },
    (params) => {
      secondId = String(lastToolResults(params)[0]!.json!.graphicId);
      const old = premiere.clips().find((c) => c.name === "Carrot counter")!;
      return { content: [{ type: "tool_use", id: "u3", name: "timeline_edit", input: { title: "Move the counter to the bottom left, in red", snapshotVersion: 2, operations: [{ type: "graphic.remove", clipId: old.id }, { type: "graphic.place", graphicId: secondId, trackIndex: 2, start: 20 }] } }] };
    },
    { content: [{ type: "text", text: "Done." }] },
  );
  const changed = await say("Make it red and put it bottom left");
  assert.notEqual(secondId, firstId);
  assert.deepEqual(only(changed, "graphic").map((g) => g.graphicId), [firstId, secondId]);
  assert.deepEqual(only(changed, "confirm"), [], "swapping one of our graphics removes nothing the person made, so there is no question");
  assert.deepEqual(v3().map((c) => [c.start, c.end, c.mediaPath]), [[20, 32, bridge.graphics!.file(secondId)]]);
  assert.ok(fs.existsSync(file), "the first version's file is kept");
  assert.deepEqual((bridge.graphics!.get(secondId)!.settings as { eventsAt: number[]; accent: string }).eventsAt, ticks, "the events carried over");

  // Restore puts the first version back
  const swap = only(changed, "edit")[1]!;
  await act(clientMessage("ui.chat.undo", { recordId: swap.recordId }), (c) => only(c, "edit")[1]?.status === "undone");
  assert.deepEqual(v3().map((c) => c.mediaPath), [file]);
});

test("a graphic meant for one start cannot be dropped somewhere else, and a taken spot is refused before anything changes", real, async () => {
  const { premiere, say } = await setup();
  const results: string[] = [];
  steps.push(
    { content: [{ type: "tool_use", id: "t1", name: "sequence_read", input: {} }] },
    { content: [{ type: "tool_use", id: "t2", name: "graphic_create", input: { title: "Notes", template: "caption", settings: { lines: [{ text: "Here we go", from: 50.5, to: 52 }] }, startsAtSeconds: 50, durationSeconds: 3 } }] },
    (params) => {
      const id = String(lastToolResults(params)[0]!.json!.graphicId);
      return { content: [
        { type: "tool_use", id: "t3", name: "timeline_edit", input: { title: "Elsewhere", snapshotVersion: 1, operations: [{ type: "graphic.place", graphicId: id, trackIndex: 2, start: 60 }] } },
        { type: "tool_use", id: "t4", name: "timeline_edit", input: { title: "On the footage", snapshotVersion: 1, operations: [{ type: "graphic.place", graphicId: id, trackIndex: 0, start: 50 }] } },
      ] };
    },
    (params) => {
      results.push(...lastToolResults(params).map((r) => r.content));
      return { content: [{ type: "text", text: "It did not fit." }] };
    },
  );
  const before = premiere.appliedCount;
  const chat = await say("Put a note at 50 seconds");
  assert.ok(results.length === 2, JSON.stringify(chat.items.map((i) => (i.kind === "notice" || i.kind === "assistant" ? i.text : i.kind))));
  assert.match(results[0]!, /timed for a start at 50 seconds/);
  assert.match(results[1]!, /overlap "Gameplay farm.mp4" on V1/);
  assert.equal(premiere.appliedCount, before, "nothing ran in Premiere");
  assert.deepEqual(chat.items.map((i) => i.kind), ["user", "graphic", "assistant"]);
});
