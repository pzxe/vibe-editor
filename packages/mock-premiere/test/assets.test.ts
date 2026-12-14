// Assets end to end: a message → Claude's tools → a licensed search → the file in the library →
// a clip on the simulated timeline → tiles and previews in the chat.
// The model's side is a recorded script and the web is a stand-in: no real server is contacted.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, test } from "node:test";
import WebSocket from "ws";
import { startBridge } from "@vibe/bridge";
import type { Bridge } from "@vibe/bridge";
import { createAssets } from "@vibe/bridge/assets";
import { ClaudeApiEngine } from "@vibe/bridge/engines";
import { lastToolResults, scripted } from "@vibe/bridge/engines/testing";
import type { ScriptedResponse } from "@vibe/bridge/engines/testing";
import { createLogger } from "@vibe/bridge/logger";
import { MemorySecretStore } from "@vibe/bridge/secrets";
import { ExecutorSession } from "@vibe/executor-core";
import { clientMessage, parseServerMessage } from "@vibe/protocol";
import type { ChatState, ClientMessage, ServerMessage } from "@vibe/protocol";
import { BridgeClient } from "@vibe/protocol/client";
import { SimulatedPremiere } from "../src/model.ts";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-assets-e2e-"));
const log = createLogger({ console: false });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let bridge: Bridge;
const cleanup: Array<() => void | Promise<void>> = [];

// ---------- a stand-in web ----------

const POP = (() => {
  const samples = Buffer.alloc(8000, 3);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "latin1");
  header.writeUInt32LE(36 + samples.length, 4);
  header.write("WAVEfmt ", 8, "latin1");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(8000, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write("data", 36, "latin1");
  header.writeUInt32LE(samples.length, 40);
  return Buffer.concat([header, samples]);
})();
const asked: string[] = [];
const answers: Record<string, Buffer | string> = {
  "https://api.openverse.org/v1/audio/": JSON.stringify({
    results: [
      { id: "pop-1", title: "Cartoon pop", creator: "Sam Sounds", url: "https://cdn.freesound.org/previews/1/pop.mp3", foreign_landing_url: "https://freesound.org/people/sam/sounds/1", license: "by", license_version: "4.0", source: "freesound", filetype: "mp3", mature: false, duration: 1000, tags: [{ name: "pop" }] },
      { id: "pop-2", title: "Not for videos", creator: "Someone", url: "https://cdn.freesound.org/previews/2/nc.mp3", license: "by-nc", license_version: "4.0", source: "freesound", filetype: "mp3", mature: false, duration: 900 },
    ],
  }),
  "https://cdn.freesound.org/previews/1/pop.mp3": POP,
};
const fakeFetch = async (input: string) => {
  asked.push(input);
  const body = answers[input] ?? answers[input.split("?")[0]!];
  return body === undefined ? new Response("no", { status: 404 }) : new Response(typeof body === "string" ? body : new Uint8Array(body));
};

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
  bridge = await startBridge({ host: "127.0.0.1", port: 0, dataDir, uiDir: dataDir, allowedOrigins: [], authTimeoutMs: 500, commandTimeoutMs: 300, planTimeoutMs: 3000, logToConsole: false }, log, {
    secrets: new MemorySecretStore(),
    engines: (apiKey) => [new ClaudeApiEngine({ apiKey, log, streamer: script.streamer })],
    media: null,
    graphics: null,
    speech: null,
    assets: createAssets({ dataDir, media: null, log, webSearch: true, fetch: fakeFetch }),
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
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function tokenFor(role: "ui" | "executor"): Promise<string> {
  const res = await fetch(`http://127.0.0.1:${bridge.port}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: bridge.key, role, name: `test-${role}` }) });
  return ((await res.json()) as { token: string }).token;
}

async function setup() {
  const premiere = new SimulatedPremiere();
  const executorToken = await tokenFor("executor");
  const executorClient: BridgeClient = new BridgeClient({ url: `ws://127.0.0.1:${bridge.port}/ws`, token: executorToken, onMessage: (m) => void session.onMessage(m), onAuthenticated: () => session.onConnected() });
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
  return { premiere, say, act, uiToken, executorToken };
}

type Item<K extends ChatState["items"][number]["kind"]> = Extract<ChatState["items"][number], { kind: K }>;
const only = <K extends ChatState["items"][number]["kind"]>(chat: ChatState, kind: K) => chat.items.filter((i): i is Item<K> => i.kind === kind);
type Body = { snapshotVersion: number; tracks: Array<{ kind: string; trackIndex: number; clips: Array<{ clipId: string; name: string; start: number; end: number; assetId?: string }> }> };

test("a sound effect is found under an accepted licence, kept with its credit, placed on an audio track, and can be put back", async () => {
  const { premiere, say, act, uiToken, executorToken } = await setup();
  const pops = () => premiere.clips().filter((c) => c.name === "Cartoon pop");
  let ref = "";
  let assetId = "";
  let track = -1;
  let credit = "";

  steps.push(
    { content: [{ type: "tool_use", id: "t1", name: "sequence_read", input: {} }] },
    (params) => {
      const body = lastToolResults(params)[0]!.json as Body;
      // an audio track with nothing between 40 and 42 seconds
      track = body.tracks.filter((t) => t.kind === "audio").find((t) => t.clips.every((c) => c.end <= 40 || c.start >= 42))!.trackIndex;
      return { content: [{ type: "tool_use", id: "t2", name: "assets_search", input: { query: "cartoon pop", media: "audio" } }] };
    },
    (params) => {
      const found = lastToolResults(params)[0]!.json as { onTheWeb: Array<{ ref: string; title: string; licence: string }>; leftOut: string };
      assert.deepEqual(found.onTheWeb.map((r) => [r.title, r.licence]), [["Cartoon pop", "CC BY 4.0"]], "the non-commercial one is never offered");
      assert.match(found.leftOut, /^1 more/);
      ref = found.onTheWeb[0]!.ref;
      return { content: [{ type: "tool_use", id: "t3", name: "asset_add", input: { ref } }] };
    },
    (params) => {
      const added = lastToolResults(params)[0]!.json as { assetId: string; credit: string };
      assetId = added.assetId;
      credit = added.credit;
      return { content: [{ type: "tool_use", id: "t4", name: "timeline_edit", input: { title: "Add a pop at 40 seconds", snapshotVersion: 1, operations: [{ type: "asset.place", assetId, trackIndex: track, start: 40, file: "C:\\somewhere\\else.wav" }] } }] };
    },
    { content: [{ type: "text", text: "I added a pop at 40 seconds. It needs a credit." }] },
  );
  const chat = await say("Add a cartoon pop sound at 40 seconds");
  assert.deepEqual(chat.items.map((i) => i.kind), ["user", "assets", "assets", "edit", "assistant"], "the person sees what was found, what was kept, then the change and the reply");
  const [foundCard, keptCard] = only(chat, "assets");
  assert.deepEqual(foundCard!.items.map((t) => [t.ref, t.title, t.by, t.licence, t.needsCredit, t.inLibrary]), [[ref, "Cartoon pop", "Sam Sounds", "CC BY 4.0", true, false]]);
  assert.deepEqual(keptCard!.items.map((t) => [t.ref, t.inLibrary]), [[assetId, true]]);

  // the library: the file, and everything known about it
  const asset = bridge.assets!.get(assetId)!;
  const file = bridge.assets!.file(assetId)!;
  assert.deepEqual(fs.readFileSync(file), POP);
  assert.ok(file.startsWith(path.join(dataDir, "library", "files")));
  assert.deepEqual([asset.source.kind, asset.creator, asset.licence.id, asset.licence.url, asset.credit], ["web", "Sam Sounds", "by", "https://creativecommons.org/licenses/by/4.0/", credit]);
  assert.equal(credit, '"Cartoon pop" by Sam Sounds, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). https://freesound.org/people/sam/sounds/1');
  assert.deepEqual([...new Set(asked.map((url) => new URL(url).host))].sort(), ["api.openverse.org", "cdn.freesound.org"], "nothing else was contacted");

  // the timeline: one new audio clip showing the library's file, not the path the model wrote
  assert.deepEqual(pops().map((c) => [c.start, c.end, c.kind, c.mediaPath]), [[40, 41, "audio", file]]);
  const [edit] = only(chat, "edit");
  assert.deepEqual([edit!.status, edit!.undo], ["applied", "checkpoint"]);
  const record = bridge.history.get(edit!.recordId)!;
  assert.deepEqual([record.approvedBy, record.operations[0]!.verified, record.checkpoint !== null], ["policy", true, true]);

  // what the chat plays: the sound, served only to the paired interface
  const address = (which: string) => `http://127.0.0.1:${bridge.port}/api/assets/${which}/preview`;
  for (const which of [ref, assetId]) {
    const preview = await fetch(address(which), { headers: { Authorization: `Bearer ${uiToken}` } });
    assert.equal(preview.status, 200, which);
    assert.equal(preview.headers.get("content-type"), "audio/wav");
    assert.equal(preview.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()), POP);
  }
  assert.equal((await fetch(address(assetId))).status, 401);
  assert.equal((await fetch(address(assetId), { headers: { Authorization: `Bearer ${executorToken}` } })).status, 401);
  assert.equal((await fetch(address("ast-0000000000000000"), { headers: { Authorization: `Bearer ${uiToken}` } })).status, 404);
  assert.equal((await fetch(address("..%2f..%2fsecrets"), { headers: { Authorization: `Bearer ${uiToken}` } })).status, 404);

  // asking for the credits
  steps.push({ content: [{ type: "tool_use", id: "c1", name: "assets_credits", input: {} }] }, (params) => {
    assert.deepEqual((lastToolResults(params)[0]!.json as { mustBeCredited: string[] }).mustBeCredited, [credit]);
    return { content: [{ type: "text", text: credit }] };
  });
  await say("What do I need to credit?");

  // Restore takes the clip off again; the file stays in the library
  await act(clientMessage("ui.chat.undo", { recordId: edit!.recordId }), (c) => only(c, "edit")[0]?.status === "undone");
  assert.deepEqual(pops(), []);
  assert.ok(fs.existsSync(file));
});

test("a sound cannot go on a video track or on top of another clip, and nothing changes when it is refused", async () => {
  const { premiere, say } = await setup();
  const before = JSON.stringify(premiere.clips());
  const results: string[] = [];
  steps.push(
    { content: [{ type: "tool_use", id: "t1", name: "assets_search", input: { query: "pop", media: "audio", where: "library" } }] },
    (params) => {
      const mine = (lastToolResults(params)[0]!.json as { alreadyInLibrary: Array<{ assetId: string }> }).alreadyInLibrary;
      assert.equal(mine.length, 1, "kept by the test before this one: the library outlives a conversation");
      const assetId = mine[0]!.assetId;
      return {
        content: [
          { type: "tool_use", id: "t2", name: "timeline_edit", input: { title: "Far away", snapshotVersion: 1, operations: [{ type: "asset.place", assetId, trackIndex: 150, start: 40 }] } },
          { type: "tool_use", id: "t3", name: "timeline_edit", input: { title: "Unknown", snapshotVersion: 1, operations: [{ type: "asset.place", assetId: "ast-00000000000000ff", trackIndex: 0, start: 40 }] } },
        ],
      };
    },
    (params) => {
      results.push(...lastToolResults(params).map((r) => r.content));
      return { content: [{ type: "text", text: "That did not work." }] };
    },
  );
  const chat = await say("Put the pop somewhere odd");
  assert.match(results[0]!, /Nothing was changed.*no audio track 151/);
  assert.match(results[1]!, /Nothing was changed.*no asset with the id ast-00000000000000ff/);
  assert.deepEqual(only(chat, "edit"), []);
  assert.equal(JSON.stringify(premiere.clips()), before);
});
