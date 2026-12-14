// Chat end to end: a message to an AI engine → the execution pipeline → the simulated Premiere.
// Model responses are recorded scripts; nothing talks to Anthropic.
// The claims under test: an ordinary edit the person asked for is carried out, checked and
// undoable from the chat; anything that removes something waits for the person's own yes.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, test } from "node:test";
import WebSocket from "ws";
import { startBridge } from "@vibe/bridge";
import type { Bridge } from "@vibe/bridge";
import { ClaudeApiEngine, ClaudeCodeEngine } from "@vibe/bridge/engines";
import type { ClaudeAccount, Cli } from "@vibe/bridge/engines";
import { lastToolResults, scripted } from "@vibe/bridge/engines/testing";
import type { ScriptedResponse } from "@vibe/bridge/engines/testing";
import { createLogger } from "@vibe/bridge/logger";
import { MemorySecretStore } from "@vibe/bridge/secrets";
import { ExecutorSession } from "@vibe/executor-core";
import { clientMessage, parseServerMessage } from "@vibe/protocol";
import type { ChatState, ClientMessage, ServerMessage } from "@vibe/protocol";
import { BridgeClient } from "@vibe/protocol/client";
import { FEATURES_CEP, INTERNAL_CEP, SimulatedPremiere } from "../src/model.ts";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-chat-e2e-"));
const log = createLogger({ console: false });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let bridge: Bridge;
const cleanup: Array<() => void | Promise<void>> = [];

type Step = ScriptedResponse | ((params: Parameters<ReturnType<typeof scripted>["streamer"]>[0]) => ScriptedResponse);
const steps: Step[] = [];
const script = scripted(
  Array.from({ length: 200 }, () => (params: Parameters<ReturnType<typeof scripted>["streamer"]>[0]) => {
    const step = steps.shift();
    if (!step) throw new Error("the test did not script this request");
    return typeof step === "function" ? step(params) : step;
  }),
);
/** What the stand-in Claude Code was asked, most recent last. */
const codePrompts: string[] = [];
const codeCli: Cli = ({ prompt, args }) => {
  codePrompts.push(prompt);
  return (async function* () {
    const tools = bridge.chat.outsideTools().map((tool) => `mcp__vibe__${tool.name}`);
    yield { type: "system", subtype: "init", session_id: "s1", model: args[args.indexOf("--model") + 1], claude_code_version: "test", apiKeySource: "none", tools, mcp_servers: [{ name: "vibe", status: "connected" }] };
    yield { type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", delta: { type: "text_delta", text: "Continuing from where you left off." } } };
    yield { type: "result", subtype: "success", is_error: false, result: "" };
  })() as never;
};
const onPlan: ClaudeAccount = { current: { state: "plan", plan: "Max" }, check: async () => ({ state: "plan", plan: "Max" }), openSignIn() {} };

before(async () => {
  bridge = await startBridge({ host: "127.0.0.1", port: 0, dataDir, uiDir: dataDir, allowedOrigins: [], authTimeoutMs: 500, commandTimeoutMs: 300, planTimeoutMs: 3000, logToConsole: false }, log, {
    secrets: new MemorySecretStore(),
    engines: (apiKey) => [new ClaudeApiEngine({ apiKey, log, streamer: script.streamer }), new ClaudeCodeEngine({ dataDir, log, cli: codeCli, account: onPlan, executable: "test-claude", env: {} })],
  });
  bridge.chat.setEngine("claude-api");
});
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
  for (let i = 0; i < 50 && bridge.state().executor !== null; i++) await sleep(20);
  bridge.chat.clear();
  bridge.chat.setEngine("claude-api");
  bridge.chat.setAutonomy("auto");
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

async function setup(premiere = new SimulatedPremiere()) {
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
  async function wait<T extends ServerMessage["type"]>(type: T, match: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true, from = 0) {
    const deadline = Date.now() + 3000;
    for (;;) {
      const found = messages.slice(from).find((m) => m.type === type && match(m as Extract<ServerMessage, { type: T }>));
      if (found) return found as Extract<ServerMessage, { type: T }>;
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${type}; saw ${messages.slice(from).map((m) => (m.type === "error" ? `error(${m.payload.code}: ${m.payload.message})` : m.type)).join(",")}`);
      await sleep(10);
    }
  }
  send(clientMessage("auth", { token: await tokenFor("ui") }));

  await wait("snapshot", (m) => m.payload.snapshot?.sequence != null);
  const uiToken = await tokenFor("ui");
  const say = async (text: string, attachments: string[] = []): Promise<ChatState> => {
    const from = messages.length;
    send(clientMessage("ui.chat.send", { text, attachments }));
    await wait("chat", (m) => m.payload.busy, from);
    return (await wait("chat", (m) => !m.payload.busy, from)).payload;
  };
  /** Sends a message from the interface and returns the chat once it shows what `until` looks for. */
  const act = async (message: ClientMessage, until: (chat: ChatState) => boolean): Promise<ChatState> => {
    const from = messages.length;
    send(message);
    return (await wait("chat", (m) => until(m.payload), from)).payload;
  };
  return { premiere, messages, send, wait, say, act, uiToken };
}

const reactionCam = (premiere: SimulatedPremiere) => premiere.clips().find((c) => c.name === "Reaction cam.mp4");
type Item<K extends ChatState["items"][number]["kind"]> = Extract<ChatState["items"][number], { kind: K }>;
const only = <K extends ChatState["items"][number]["kind"]>(chat: ChatState, kind: K) => chat.items.filter((i): i is Item<K> => i.kind === kind);
type Body = { snapshotVersion: number; tracks: Array<{ kind: string; trackIndex: number; clips: Array<{ clipId: string; name: string }> }> };

/** The scripted model: read the timeline, send one edit for "Reaction cam.mp4", then say what the result was. */
function readThenEdit(operation: (clipId: string) => Record<string, unknown>, title: string) {
  steps.push(
    { content: [{ type: "tool_use", id: "t1", name: "sequence_read", input: {} }] },
    (params) => {
      const body = lastToolResults(params)[0]!.json as Body;
      const clip = body.tracks.flatMap((t) => t.clips).find((c) => c.name === "Reaction cam.mp4")!;
      return { content: [{ type: "tool_use", id: "t2", name: "timeline_edit", input: { title, snapshotVersion: body.snapshotVersion, operations: [operation(clip.clipId)] } }] };
    },
    (params) => {
      const result = lastToolResults(params)[0]!;
      const status = String(result.json?.status ?? result.content);
      return { content: [{ type: "text", text: status.startsWith("APPLIED") ? "Done." : status.startsWith("WAITING") ? "I need your go-ahead for that." : `That did not work: ${status}` }] };
    },
  );
}

test("an edit the person asks for is carried out, checked, shown as one line, and can be undone from the chat", async () => {
  const { premiere, say, act, messages } = await setup();
  readThenEdit((clipId) => ({ type: "clip.move", clipId, start: 100 }), "Move the reaction cam to 100 s");
  const from = messages.length;
  const chat = await say("Move the reaction cam so it starts at 100 seconds");

  assert.deepEqual(chat.items.map((i) => i.kind), ["user", "edit", "assistant"], "no tool calls and no plan in the chat");
  assert.equal(only(chat, "assistant")[0]!.text, "Done.");
  const [edit] = only(chat, "edit");
  assert.deepEqual({ title: edit!.title, applied: edit!.applied, total: edit!.total, status: edit!.status, undo: edit!.undo }, { title: "Move the reaction cam to 100 s", applied: 1, total: 1, status: "applied", undo: "step" });
  assert.equal(reactionCam(premiere)!.start, 100);
  assert.equal(premiere.appliedCount, 1);
  assert.equal(bridge.plans.pending().length, 0);
  const busy = messages.slice(from).flatMap((m) => (m.type === "chat" && m.payload.busy ? [m.payload.activity] : []));
  assert.ok(busy.includes("Reading the timeline") && busy.includes("Editing the timeline"), "the working indicator says what Claude is busy with");

  // the detailed record is kept internally
  const record = bridge.history.get(edit!.recordId)!;
  assert.equal(record.approvedBy, "policy");
  assert.equal(record.source, "engine");
  assert.equal(record.request, "Move the reaction cam so it starts at 100 seconds");
  assert.ok(record.checkpoint, "a checkpoint was saved before the change");
  assert.ok(record.operations.every((o) => o.result === "done" && o.verified === true));

  // Undo, pressed by the person
  const after = await act(clientMessage("ui.chat.undo", { recordId: edit!.recordId }), (c) => only(c, "edit")[0]?.status === "undone");
  assert.equal(only(after, "edit")[0]!.undo, "none");
  assert.equal(reactionCam(premiere)!.start, 84);

  // Claude is told about it with the next message
  steps.push({ content: [{ type: "text", text: "Understood." }] });
  await say("Thanks");
  const request = script.requests[script.requests.length - 1]!;
  assert.match(request.messages[request.messages.length - 1]!.content as string, /<since_your_last_reply>[\s\S]*undid "Move the reaction cam to 100 s"[\s\S]*Thanks$/);
});

test("removing a clip waits for the person's answer in the chat; no means nothing changes", async () => {
  const { premiere, say, act } = await setup();
  readThenEdit((clipId) => ({ type: "clip.remove", clipId }), "Remove the reaction cam");
  const chat = await say("Remove the reaction cam");
  assert.deepEqual(chat.items.map((i) => i.kind), ["user", "confirm", "assistant"]);
  assert.equal(only(chat, "assistant")[0]!.text, "I need your go-ahead for that.");
  const [question] = only(chat, "confirm");
  assert.equal(question!.status, "waiting");
  assert.deepEqual(question!.steps.map((s) => s.destructive), [true]);
  assert.match(question!.steps[0]!.description, /Reaction cam\.mp4/);
  assert.equal(premiere.appliedCount, 0, "nothing runs before the answer");
  assert.ok(reactionCam(premiere));

  const declined = await act(clientMessage("ui.chat.confirm", { planId: question!.planId, revision: question!.revision, approve: false }), (c) => only(c, "confirm")[0]?.status === "cancelled");
  assert.equal(only(declined, "edit").length, 0);
  assert.equal(premiere.appliedCount, 0);
  assert.ok(reactionCam(premiere));
  assert.equal(bridge.plans.pending().length, 0);
});

test("yes removes the clip under the person's own approval, and Restore brings the timeline back", async () => {
  const { premiere, say, act, send, wait, messages } = await setup();
  readThenEdit((clipId) => ({ type: "clip.remove", clipId }), "Remove the reaction cam");
  const chat = await say("Remove the reaction cam");
  const [question] = only(chat, "confirm");

  const done = await act(clientMessage("ui.chat.confirm", { planId: question!.planId, revision: question!.revision, approve: true }), (c) => only(c, "confirm")[0]?.status === "applied" && only(c, "edit").length === 1);
  assert.equal(reactionCam(premiere), undefined);
  const [edit] = only(done, "edit");
  assert.equal(edit!.undo, "checkpoint", "a removal cannot be undone step by step; the checkpoint can be restored");
  const record = bridge.history.get(edit!.recordId)!;
  assert.equal(record.approvedBy, "person");
  assert.equal(record.planId, question!.planId);

  // answering the same question twice is refused
  const from = messages.length;
  send(clientMessage("ui.chat.confirm", { planId: question!.planId, revision: question!.revision, approve: true }));
  assert.equal((await wait("error", () => true, from)).payload.code, "unknown_plan");

  const restored = await act(clientMessage("ui.chat.undo", { recordId: edit!.recordId }), (c) => only(c, "edit")[0]?.status === "undone");
  assert.equal(only(restored, "edit")[0]!.undo, "none");
  assert.ok(reactionCam(premiere), "the clip is back");
});

test("with 'ask me before every change' on, an ordinary edit waits too", async () => {
  const { premiere, say, act, send, wait, messages } = await setup();
  const from = messages.length;
  send(clientMessage("ui.autonomy.set", { mode: "ask" }));
  await wait("engine", (m) => m.payload.autonomy === "ask", from);
  readThenEdit((clipId) => ({ type: "clip.move", clipId, start: 100 }), "Move the reaction cam to 100 s");
  const chat = await say("Move the reaction cam to 100");
  assert.deepEqual(chat.items.map((i) => i.kind), ["user", "confirm", "assistant"]);
  assert.equal(premiere.appliedCount, 0);
  assert.equal(reactionCam(premiere)!.start, 84);
  const [question] = only(chat, "confirm");
  assert.deepEqual(question!.steps.map((s) => s.destructive), [false]);

  const done = await act(clientMessage("ui.chat.confirm", { planId: question!.planId, revision: question!.revision, approve: true }), (c) => only(c, "edit").length === 1);
  assert.equal(reactionCam(premiere)!.start, 100);
  assert.equal(only(done, "edit")[0]!.undo, "step");
  assert.equal(bridge.history.get(only(done, "edit")[0]!.recordId)!.approvedBy, "person");
});

test("a question goes away when the timeline changes under it", async () => {
  const { premiere, say, wait, send, messages } = await setup();
  readThenEdit((clipId) => ({ type: "clip.remove", clipId }), "Remove the reaction cam");
  const chat = await say("Remove the reaction cam");
  const [question] = only(chat, "confirm");
  const from = messages.length;
  premiere.removeClip(reactionCam(premiere)!.id); // the person removes it by hand in Premiere
  const expired = await wait("chat", (m) => only(m.payload, "confirm")[0]?.status === "expired", from);
  assert.equal(only(expired.payload, "edit").length, 0);
  assert.equal(bridge.plans.pending().length, 0);
  const again = messages.length;
  send(clientMessage("ui.chat.confirm", { planId: question!.planId, revision: question!.revision, approve: true }));
  assert.equal((await wait("error", () => true, again)).payload.code, "unknown_plan");
  assert.equal(premiere.appliedCount, 0);
});

test("an edit with a step that cannot run changes nothing, and the model is told why", async () => {
  const { premiere, say } = await setup();
  let toldModel = "";
  steps.push(
    { content: [{ type: "tool_use", id: "t1", name: "sequence_read", input: {} }] },
    (params) => {
      const body = lastToolResults(params)[0]!.json as Body;
      const [first, second] = body.tracks.find((t) => t.kind === "video" && t.trackIndex === 0)!.clips;
      // the marker is fine; moving the second clip to 10 seconds would overlap the first
      return { content: [{ type: "tool_use", id: "t2", name: "timeline_edit", input: { title: "Marker and move", snapshotVersion: body.snapshotVersion, operations: [{ type: "marker.add", name: "Here", start: 3 }, { type: "clip.move", clipId: second!.clipId, start: 10 }] } }] };
    },
    (params) => {
      toldModel = lastToolResults(params)[0]!.content;
      return { content: [{ type: "text", text: "That move would overlap the first clip, so I left the timeline as it was." }] };
    },
  );
  const chat = await say("Add a marker at 3 seconds and move the second clip to 10 seconds");
  assert.match(toldModel, /Nothing was changed/);
  assert.match(toldModel, /step 2/);
  assert.deepEqual(chat.items.map((i) => i.kind), ["user", "assistant"]);
  assert.equal(premiere.appliedCount, 0, "the marker is not added on its own");
});

test("an edit built on a timeline that has since changed is refused, and the model is told to read again", async () => {
  const { premiere, say } = await setup();
  let refusal = "";
  steps.push(
    { content: [{ type: "tool_use", id: "t1", name: "sequence_read", input: {} }] },
    (params) => {
      const body = lastToolResults(params)[0]!.json as Body;
      const clip = reactionCam(premiere)!;
      premiere.moveClip(clip.id, 86); // the person edits in Premiere while the model is thinking
      return { delayMs: 300, content: [{ type: "tool_use", id: "t2", name: "timeline_edit", input: { title: "Stale", snapshotVersion: body.snapshotVersion, operations: [{ type: "clip.setDisabled", clipId: clip.id, disabled: true }] } }] };
    },
    (params) => {
      refusal = lastToolResults(params)[0]!.content;
      return { content: [{ type: "text", text: "The timeline changed while I was working; nothing was changed." }] };
    },
  );
  const chat = await say("Turn off the reaction cam");
  assert.match(refusal, /timeline changed/);
  assert.equal(only(chat, "edit").length, 0);
  assert.equal(premiere.appliedCount, 0);
  assert.equal(reactionCam(premiere)!.disabled, false);
});

test("an attached file is named to Claude by id, opened through a tool, and shown in the chat", async () => {
  const { say, uiToken } = await setup();
  const upload = await fetch(`http://127.0.0.1:${bridge.port}/api/attachments`, { method: "POST", headers: { Authorization: `Bearer ${uiToken}`, "X-Vibe-Filename": encodeURIComponent("shot list.txt"), "Content-Type": "text/plain" }, body: "1. Wide shot of the farm\n2. Close-up of the carrots" });
  const { attachment } = (await upload.json()) as { attachment: { id: string } };
  let opened = "";
  steps.push(
    (params) => {
      const message = params.messages[params.messages.length - 1]!.content as string;
      assert.match(message, new RegExp(`<attachments>\\n- id ${attachment.id}: "shot list.txt" \\(text, 1 kB\\)`));
      return { content: [{ type: "tool_use", id: "t1", name: "attachment_view", input: { attachmentId: attachment.id } }] };
    },
    (params) => {
      opened = lastToolResults(params)[0]!.content;
      return { content: [{ type: "text", text: "Your list has two shots." }] };
    },
  );
  const chat = await say("What is in this?", [attachment.id]);
  assert.match(opened, /Close-up of the carrots/);
  const [user] = only(chat, "user");
  assert.deepEqual(user!.attachments.map((a) => [a.id, a.name, a.kind]), [[attachment.id, "shot list.txt", "text"]]);
  assert.deepEqual(chat.items.map((i) => i.kind), ["user", "assistant"]);

  // a new chat throws the stored copies away
  bridge.chat.clear();
  const gone = await fetch(`http://127.0.0.1:${bridge.port}/api/attachments/${attachment.id}`, { headers: { Authorization: `Bearer ${uiToken}` } });
  assert.equal(gone.status, 404);
});

test("switching engine hands the conversation over, and the active engine is always reported", async () => {
  const { messages, send, wait, say } = await setup();
  steps.push({ content: [{ type: "text", text: "There are five gameplay clips on V1." }] });
  const first = await say("How many clips are on V1?");
  const reply = first.items[first.items.length - 1] as Extract<ChatState["items"][number], { kind: "assistant" }>;
  assert.equal(reply.engine, "claude-api");

  let from = messages.length;
  send(clientMessage("ui.engine.set", { engine: "claude-code" }));
  assert.equal((await wait("engine", (m) => m.payload.active === "claude-code", from)).payload.engines.find((e) => e.id === "claude-code")!.available, true);
  const second = await say("And on V2?");
  assert.ok(second.items.some((i) => i.kind === "notice" && /Switched to Claude Code/.test(i.text)));
  const last = second.items[second.items.length - 1] as Extract<ChatState["items"][number], { kind: "assistant" }>;
  assert.equal(last.engine, "claude-code");
  assert.equal(last.model, "claude-sonnet-5-5");
  const prompt = codePrompts[codePrompts.length - 1]!;
  assert.match(prompt, /Person: How many clips are on V1\?/);
  assert.match(prompt, /Assistant: There are five gameplay clips on V1\./);
  assert.match(prompt, /And on V2\?$/);

  // a second message on the same engine is not seeded again
  await say("Thanks");
  assert.equal(codePrompts[codePrompts.length - 1], "Thanks");

  // back on the first engine: it is given only what it missed
  from = messages.length;
  send(clientMessage("ui.engine.set", { engine: "claude-api" }));
  await wait("engine", (m) => m.payload.active === "claude-api", from);
  steps.push({ content: [{ type: "text", text: "You're welcome." }] });
  await say("One more thing");
  const request = script.requests[script.requests.length - 1]!;
  const lastMessage = request.messages[request.messages.length - 1]!.content as string;
  assert.match(lastMessage, /Person: And on V2\?/);
  assert.match(lastMessage, /Continuing from where you left off\./);
  assert.doesNotMatch(lastMessage, /How many clips are on V1/, "it already has that turn in its own history");
  assert.equal(request.messages.length, 3);
});

// ---------- phase 5: effects, settings, keyframes, transitions, cutting ----------

type EffectsBody = { snapshotVersion: number; effects: Array<{ effectIndex: number; name: string; matchName: string; settings: Array<{ paramIndex: number; name: string; value: unknown; keyframeCount?: number }> }> };
const camIn = (body: Body) => body.tracks.flatMap((t) => t.clips).find((c) => c.name === "Reaction cam.mp4")!;
const use = (id: string, name: string, input: unknown): ScriptedResponse => ({ content: [{ type: "tool_use", id, name, input }] });
const statusOf = (params: Parameters<ReturnType<typeof scripted>["streamer"]>[0]) => {
  const result = lastToolResults(params)[0]!;
  return String(result.json?.status ?? result.content);
};

test("an effect is found in the catalog, added, read back, then set and animated; each change can be undone", async () => {
  const { premiere, say, act } = await setup();
  let clipId = "";
  let version = 0;
  steps.push(
    use("t1", "effects_list", { search: "blur" }),
    (params) => {
      const list = lastToolResults(params)[0]!.json as { videoEffects: Array<{ matchName: string; name: string }> };
      assert.deepEqual(list.videoEffects.map((e) => e.name), ["Gaussian Blur"]);
      return use("t2", "sequence_read", {});
    },
    (params) => {
      const body = lastToolResults(params)[0]!.json as Body & { operationsAvailableNow: string[] };
      assert.ok(["clip.split", "effect.add", "effect.setKeyframes", "transition.add", "track.setMuted"].every((type) => body.operationsAvailableNow.includes(type)));
      return use("t3", "timeline_edit", { title: "Blur the reaction cam", snapshotVersion: body.snapshotVersion, operations: [{ type: "effect.add", clipId: camIn(body).clipId, matchName: "AE.ADBE Gaussian Blur 2" }] });
    },
    (params) => {
      assert.match(statusOf(params), /^APPLIED/);
      return use("t4", "sequence_read", {});
    },
    (params) => {
      const body = lastToolResults(params)[0]!.json as Body;
      const cam = camIn(body) as Body["tracks"][number]["clips"][number] & { effects?: string[] };
      assert.deepEqual(cam.effects, ["Gaussian Blur"], "sequence_read names the added effects");
      clipId = cam.clipId;
      version = body.snapshotVersion;
      return use("t5", "clip_effects", { clipId });
    },
    (params) => {
      const body = lastToolResults(params)[0]!.json as EffectsBody;
      assert.deepEqual(body.effects.map((e) => e.name), ["Motion", "Opacity", "Gaussian Blur"]);
      const blur = body.effects[2]!;
      const scale = body.effects[0]!.settings.find((s) => s.name === "Scale")!;
      return use("t6", "timeline_edit", {
        title: "Set the blur and zoom in",
        snapshotVersion: version,
        operations: [
          { type: "effect.setParam", clipId, effectIndex: blur.effectIndex, paramIndex: blur.settings.find((s) => s.name === "Blurriness")!.paramIndex, value: 40 },
          { type: "effect.setKeyframes", clipId, effectIndex: 0, paramIndex: scale.paramIndex, keyframes: [{ time: 84, value: 100, ease: "easeOut" }, { time: 85, value: 120 }] },
        ],
      });
    },
    (params) => ({ content: [{ type: "text", text: statusOf(params).startsWith("APPLIED") ? "Blurred, with a one-second zoom." : `That did not work: ${statusOf(params)}` }] }),
  );
  const chat = await say("Blur the reaction cam and zoom in over its first second");
  assert.deepEqual(chat.items.map((i) => i.kind), ["user", "edit", "edit", "assistant"]);
  assert.equal(only(chat, "assistant")[0]!.text, "Blurred, with a one-second zoom.");

  const cam = () => reactionCam(premiere)!;
  const blur = () => cam().effects!.find((e) => e.name === "Gaussian Blur");
  const scale = () => cam().effects![0]!.params.find((p) => p.name === "Scale")!;
  assert.equal(blur()!.params[0]!.value, 40);
  assert.equal(scale().keyframes.length, 16, "the eased second was sampled into keyframes");
  assert.deepEqual([scale().keyframes[0]!.value, scale().keyframes[15]!.value], [100, 120]);

  const [added, changed] = only(chat, "edit");
  assert.deepEqual([added!.undo, changed!.undo], ["step", "step"]);
  for (const edit of [added!, changed!]) {
    const record = bridge.history.get(edit.recordId)!;
    assert.ok(record.checkpoint && record.approvedBy === "policy");
    assert.ok(record.operations.every((o) => o.result === "done" && o.verified === true), JSON.stringify(record.operations.map((o) => o.mismatches)));
  }
  assert.match(bridge.history.get(added!.recordId)!.operations[0]!.description, /Add the effect "Gaussian Blur" to "Reaction cam\.mp4"/, "people are shown the display name");

  await act(clientMessage("ui.chat.undo", { recordId: changed!.recordId }), (c) => only(c, "edit")[1]?.status === "undone");
  assert.equal(blur()!.params[0]!.value, 0);
  assert.equal(scale().keyframes.length, 0);
  await act(clientMessage("ui.chat.undo", { recordId: added!.recordId }), (c) => only(c, "edit")[0]?.status === "undone");
  assert.equal(blur(), undefined);
});

test("an effect this Premiere does not have is refused before anything runs", async () => {
  const { premiere, say } = await setup();
  readThenEdit((clipId) => ({ type: "effect.add", clipId, matchName: "AE.Made Up Glow" }), "Add a glow");
  const chat = await say("Add a glow to the reaction cam");
  assert.match(only(chat, "assistant")[0]!.text, /That did not work: .*no effect with the match name "AE\.Made Up Glow"/);
  assert.equal(only(chat, "edit").length, 0);
  assert.equal(premiere.appliedCount, 0);
});

test("cutting a clip in two runs without asking, and Restore puts the clip back whole", async () => {
  const { premiere, say, act } = await setup();
  readThenEdit((clipId) => ({ type: "clip.split", clipId, at: 90 }), "Cut the reaction cam at 90 s");
  const chat = await say("Cut the reaction cam at 1:30");
  assert.deepEqual(chat.items.map((i) => i.kind), ["user", "edit", "assistant"], "a cut removes nothing, so there is no question");
  const pieces = () => premiere.clips().filter((c) => c.name === "Reaction cam.mp4").map((c) => [c.start, c.end, c.sourceIn, c.sourceOut]);
  assert.deepEqual(pieces(), [[84, 90, 4, 10], [90, 96, 10, 16]]);
  const [edit] = only(chat, "edit");
  assert.equal(edit!.undo, "checkpoint", "a cut is put back from the checkpoint, not step by step");
  assert.ok(bridge.history.get(edit!.recordId)!.operations.every((o) => o.verified === true));

  await act(clientMessage("ui.chat.undo", { recordId: edit!.recordId }), (c) => only(c, "edit")[0]?.status === "undone");
  assert.deepEqual(pieces(), [[84, 96, 4, 16]]);
});

test("a transition, a rename and a track mute in one edit, undone together", async () => {
  const { premiere, say, act } = await setup();
  steps.push(
    use("t1", "sequence_read", {}),
    (params) => {
      const body = lastToolResults(params)[0]!.json as Body;
      const clipId = camIn(body).clipId;
      return use("t2", "timeline_edit", {
        title: "Dissolve out, rename, mute music",
        snapshotVersion: body.snapshotVersion,
        operations: [
          { type: "transition.add", clipId, edge: "end", matchName: "AE.ADBE Cross Dissolve New", duration: 1 },
          { type: "clip.rename", clipId, name: "Reaction" },
          { type: "track.setMuted", trackKind: "audio", trackIndex: 1, muted: true },
        ],
      });
    },
    (params) => ({ content: [{ type: "text", text: statusOf(params).startsWith("APPLIED") ? "Done." : statusOf(params) }] }),
  );
  const chat = await say("Dissolve out of the reaction cam, call it Reaction, and mute the music");
  assert.equal(only(chat, "assistant")[0]!.text, "Done.");
  const cam = () => premiere.clips().find((c) => c.start === 84)!;
  const music = async () => (await premiere.readSnapshot()).sequence!.audioTracks[1]!.muted;
  assert.deepEqual([cam().name, cam().transitionOut?.name, await music()], ["Reaction", "Cross Dissolve", true]);
  const [edit] = only(chat, "edit");
  assert.deepEqual([edit!.applied, edit!.total, edit!.undo], [3, 3, "step"]);

  await act(clientMessage("ui.chat.undo", { recordId: edit!.recordId }), (c) => only(c, "edit")[0]?.status === "undone");
  assert.deepEqual([cam().name, cam().transitionOut, await music()], ["Reaction cam.mp4", undefined, false]);
});

test("a yes to steps that have since changed is refused; a yes to the current steps works", async () => {
  const { premiere, say, act, send, wait, messages } = await setup();
  readThenEdit((clipId) => ({ type: "clip.remove", clipId }), "Remove the reaction cam");
  const chat = await say("Remove the reaction cam");
  const [question] = only(chat, "confirm");
  const from = messages.length;
  send(clientMessage("ui.chat.confirm", { planId: question!.planId, revision: question!.revision + 1, approve: true }));
  assert.equal((await wait("error", () => true, from)).payload.code, "stale_revision");
  assert.ok(reactionCam(premiere), "nothing was removed");
  await act(clientMessage("ui.chat.confirm", { planId: question!.planId, revision: question!.revision, approve: true }), (c) => only(c, "confirm")[0]?.status === "applied");
  assert.equal(reactionCam(premiere), undefined);
});

test("taking an effect off a clip is never applied without the person: it is a removal like any other", async () => {
  const { premiere } = await setup();
  const clipId = reactionCam(premiere)!.id;
  const added = await bridge.plans.applyNow({ title: "Add blur", request: "test", operations: [{ type: "effect.add", clipId, matchName: "AE.ADBE Gaussian Blur 2" }] });
  assert.equal(added.status, "executed");
  const index = reactionCam(premiere)!.effects!.length - 1;
  await assert.rejects(bridge.plans.applyNow({ title: "Take it off", request: "test", operations: [{ type: "effect.remove", clipId, effectIndex: index }] }), /confirm/i);
  const plan = bridge.plans.propose({ title: "Take it off", request: "test", source: "engine", operations: [{ type: "effect.remove", clipId, effectIndex: index }] });
  assert.equal(plan.operations[0]!.destructive, true);
  assert.equal(reactionCam(premiere)!.effects!.length, index + 1, "still there");
});

const tool = (name: string, input: Record<string, unknown>): ScriptedResponse => ({ content: [{ type: "tool_use", id: `u-${name}-${Math.random()}`, name, input }] });
const reply = (text: string): ScriptedResponse => ({ content: [{ type: "text", text }] });
const offered = () => script.requests.at(-1)!.tools!.map((one) => (one as { name: string }).name);

test("questions are asked only when the person allowed it, and the answers become their next message", async () => {
  const { say, act, send, wait, messages } = await setup();
  steps.push(reply("ok"));
  await say("zoom in");
  assert.ok(!offered().includes("person_ask"), "off at first");

  const from = messages.length;
  send(clientMessage("ui.questions.set", { allowed: true }));
  await wait("engine", (m) => m.payload.questions, from);
  const questions = [
    { question: "Where?", options: [{ label: "At every cut" }, { label: "On the faces" }] },
    { question: "How fast?", options: [{ label: "Fast" }, { label: "Slow" }], several: true },
  ];
  steps.push(tool("person_ask", { questions }), reply("Choose above."));
  const asked = await say("zoom in");
  const [card] = only(asked, "questions");
  assert.deepEqual([card!.status, card!.questions.length], ["waiting", 2]);

  steps.push(reply("Right."));
  const done = await act(clientMessage("ui.chat.answer", { itemId: card!.id, answers: [{ chosen: [1], text: "" }, { chosen: [0, 1], text: "بالتدريج" }] }), (c) => !c.busy && only(c, "questions")[0]!.status === "answered" && only(c, "assistant").at(-1)!.text === "Right.");
  assert.deepEqual(only(done, "questions")[0]!.answers, ["On the faces", "Fast + Slow + بالتدريج"]);
  assert.equal(only(done, "user").at(-1)!.text, "Where?\nOn the faces\n\nHow fast?\nFast + Slow + بالتدريج");

  // answering twice is refused; writing something else leaves questions behind
  const later = messages.length;
  send(clientMessage("ui.chat.answer", { itemId: card!.id, answers: [{ chosen: [0], text: "" }] }));
  assert.match((await wait("error", () => true, later)).payload.message, /no longer open/);
  steps.push(tool("person_ask", { questions: questions.slice(0, 1) }), reply("?"), reply("Fine."));
  await say("zoom again");
  assert.equal(only(await say("never mind"), "questions").at(-1)!.status, "passed");
  bridge.chat.setQuestions(false);
});

test("with the inner interface switched off, Claude is not offered what needs it, and a waiting plan for it is dropped", async () => {
  const { premiere, send, messages } = await setup(new SimulatedPremiere({ features: FEATURES_CEP, internal: INTERNAL_CEP }));
  const clipId = reactionCam(premiere)!.id;
  const speed = { type: "clip.setSpeed", clipId, speed: 2, reversed: false } as const;
  assert.equal((await bridge.plans.applyNow({ title: "Faster", request: "test", operations: [speed] })).status, "executed");
  assert.equal(reactionCam(premiere)!.speed, 2);
  const plan = bridge.plans.propose({ title: "Slower", request: "test", source: "engine", operations: [{ ...speed, clipId: reactionCam(premiere)!.id, speed: 1 }] });
  const from = messages.length;
  send(clientMessage("ui.internal.set", { allowed: false }));
  for (let i = 0; i < 100 && messages.length === from; i++) await sleep(10);
  await sleep(50);
  const left = bridge.plans.pending().find((one) => one.id === plan.id);
  assert.ok(!left || left.operations.every((one) => one.issue), "the waiting plan can no longer be approved");
  await assert.rejects(bridge.plans.applyNow({ title: "Slower", request: "test", operations: [{ ...speed, clipId: reactionCam(premiere)!.id, speed: 1 }] }));
  assert.equal(reactionCam(premiere)!.speed, 2);
  bridge.chat.setInternal(true);
});

test("Claude reads the project, looks at the picture, makes files and exports; files appear in the chat", async () => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-app-"));
  cleanup.push(() => fs.rmSync(app, { recursive: true, force: true }));
  const presets = path.join(app, "MediaIO", "systempresets", "4D6F6F56_48323634");
  fs.mkdirSync(presets, { recursive: true });
  fs.writeFileSync(path.join(presets, "a.epr"), "<PresetName>$$$/AME/x=Match Source - High bitrate</PresetName>");
  const premiere = new SimulatedPremiere({ features: { ...FEATURES_CEP, "export.sequence": true, "export.frame": true }, internal: INTERNAL_CEP, appFolder: app });
  const { say, uiToken } = await setup(premiere);
  const results: Array<ReturnType<typeof lastToolResults>[number]> = [];
  const then = (next: ScriptedResponse) => (params: Parameters<typeof lastToolResults>[0]) => (results.push(lastToolResults(params)[0]!), next);
  steps.push(
    tool("project_read", {}),
    then(tool("timeline_look", { atSeconds: [1] })),
    then(tool("playback_control", { playing: true })),
    then(tool("file_create", { name: "ملاحظات", format: "txt", content: "مرحبا" })),
    then(tool("file_create", { name: "جدول", format: "xlsx", content: "a,b\n1,2" })),
    then(tool("sound_make", { name: "whoosh", kind: "whoosh", seconds: 1 })),
    then(tool("timeline_export", {})),
    then(tool("file_create", { name: "../../evil", format: "txt", content: "x" })),
    then(reply("All there.")),
  );
  const chat = await say("make me everything");
  assert.equal(only(chat, "assistant").at(-1)?.text, "All there.", JSON.stringify(chat.items));
  for (const result of results) assert.equal(result.is_error, false, result.content);
  assert.equal(results[1]!.images, 1);
  assert.equal(premiere.playing, true);
  const files = only(chat, "file");
  assert.deepEqual(files.map((f) => [path.extname(f.name), f.media]), [[".txt", "text"], [".xlsx", "other"], [".wav", "audio"], [".mp4", "video"], [".txt", "text"]]);
  for (const file of files) {
    assert.doesNotMatch(file.name, /[\\/]|\.\./);
    const address = `http://127.0.0.1:${bridge.port}/api/exports/file/${encodeURIComponent(file.name)}`;
    assert.equal((await fetch(address)).status, 401, "only with the panel's own token");
    const got = await fetch(address, { headers: { authorization: `Bearer ${uiToken}` } });
    assert.equal(got.status, 200);
    assert.equal((await got.arrayBuffer()).byteLength, file.size);
  }
  assert.equal((await fetch(`http://127.0.0.1:${bridge.port}/api/exports/file/${encodeURIComponent("../secrets.json")}`, { headers: { authorization: `Bearer ${uiToken}` } })).status, 404);
});
