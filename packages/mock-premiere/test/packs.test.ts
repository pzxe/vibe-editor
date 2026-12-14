// Workflow packs end to end: a message → Claude opens a workflow → its helper works out the
// edit → the usual pipeline applies it to the simulated timeline, pausing for the person where
// something is removed. The model's side is a recorded script; the sound measurements are a stand-in.
import assert from "node:assert/strict";
import type { TextMove, TextStyle } from "@vibe/protocol";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, test } from "node:test";
import WebSocket from "ws";
import { startBridge } from "@vibe/bridge";
import type { Bridge } from "@vibe/bridge";
import { ClaudeApiEngine } from "@vibe/bridge/engines";
import { lastToolResults, scripted } from "@vibe/bridge/engines/testing";
import type { ScriptedResponse } from "@vibe/bridge/engines/testing";
import { createLogger } from "@vibe/bridge/logger";
import { MemorySecretStore } from "@vibe/bridge/secrets";
import { ExecutorSession } from "@vibe/executor-core";
import { clientMessage, parseServerMessage } from "@vibe/protocol";
import type { ChatState, ClientMessage, EngineStatus, ServerMessage } from "@vibe/protocol";
import { BridgeClient } from "@vibe/protocol/client";
import { FEATURES_CEP, SimulatedPremiere } from "../src/model.ts";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-packs-e2e-"));
const log = createLogger({ console: false });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let bridge: Bridge;
const cleanup: Array<() => void | Promise<void>> = [];
const FARM = "C:\\footage\\Gameplay farm.mp4";

type Params = Parameters<ReturnType<typeof scripted>["streamer"]>[0];
const steps: Array<ScriptedResponse | ((params: Params) => ScriptedResponse)> = [];
const requests: Params[] = [];
/** an assertion that failed inside the recorded script, so the test can show it */
let scriptError = "";
const script = scripted(
  Array.from({ length: 40 }, () => (params: Params) => {
    requests.push(params);
    const step = steps.shift();
    if (!step) throw new Error("the test did not script this request");
    try {
      return typeof step === "function" ? step(params) : step;
    } catch (error) {
      scriptError = String((error as Error).message);
      throw error;
    }
  }),
);

/** Stands in for FFmpeg: the farm recording is quiet from 30 to 32 s and from 80 to 83 s of the file. */
const media = {
  probe: async () => ({ hasAudio: true, hasVideo: true, durationSeconds: 200 }),
  silence: async (file: string) => (file === FARM ? [{ start: 30, end: 32 }, { start: 80, end: 83 }] : []),
};

/** what the stand-in for the maker of texts was asked for */
const made: Array<{ name: string; text: string; style: TextStyle; enter: TextMove; exit: TextMove }> = [];
before(async () => {
  bridge = await startBridge({ host: "127.0.0.1", port: 0, dataDir, uiDir: dataDir, allowedOrigins: [], authTimeoutMs: 500, commandTimeoutMs: 300, planTimeoutMs: 3000, logToConsole: false }, log, {
    secrets: new MemorySecretStore(),
    engines: (apiKey) => [new ClaudeApiEngine({ apiKey, log, streamer: script.streamer })],
    media: media as never,
    graphics: null,
    speech: null,
    assets: null,
    texts: {
      fonts: { list: () => [], find: () => null },
      byName: (name) => made.find((one) => one.name === name) ?? null,
      make: ({ text, style, enter, exit }) => (made.push({ name: text, text, style, enter, exit }), { file: path.join(dataDir, "text.mogrt"), name: text, style }),
    },
  });
});
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
  for (let i = 0; i < 50 && bridge.state().executor !== null; i++) await sleep(20);
  bridge.chat.clear();
  steps.length = 0;
  requests.length = 0;
});
after(async () => {
  await bridge.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function tokenFor(role: "ui" | "executor"): Promise<string> {
  const res = await fetch(`http://127.0.0.1:${bridge.port}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: bridge.key, role, name: `test-${role}` }) });
  return ((await res.json()) as { token: string }).token;
}

async function setup(features?: Record<string, boolean>) {
  const premiere = new SimulatedPremiere({ media: { "Gameplay farm.mp4": FARM }, ...(features ? { features } : {}) });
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
  send(clientMessage("auth", { token: await tokenFor("ui") }));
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
  const engine = async (message: ClientMessage, until: (status: EngineStatus) => boolean): Promise<EngineStatus> => {
    const from = messages.length;
    send(message);
    return (await wait("engine", (m) => until(m.payload), from)).payload;
  };
  return { premiere, say, act, engine };
}

type Item<K extends ChatState["items"][number]["kind"]> = Extract<ChatState["items"][number], { kind: K }>;
const only = <K extends ChatState["items"][number]["kind"]>(chat: ChatState, kind: K) => chat.items.filter((i): i is Item<K> => i.kind === kind);
type Body = { tracks: Array<{ kind: string; trackIndex: number; clips: Array<{ clipId: string; name: string; start: number; end: number }> }> };
const toolNames = (params: Params) => (params.tools ?? []).map((t) => (t as { name: string }).name);
const spans = async (premiere: SimulatedPremiere, track: string) => {
  const sequence = (await premiere.readSnapshot()).sequence!;
  return [...sequence.videoTracks, ...sequence.audioTracks].find((t) => t.name === track)!.clips.map((c) => [c.name, Math.round(c.start * 100) / 100, Math.round(c.end * 100) / 100]);
};

test("cut out the pauses: one request cuts at the pauses at once, waits for a yes before removing them, and Restore puts everything back", async () => {
  const { premiere, say, act } = await setup();
  const before = { v1: await spans(premiere, "V1"), a1: await spans(premiere, "A1"), v2: await spans(premiere, "V2") };
  let clipId = "";
  let prepared = "";

  steps.push(
    (params) => {
      assert.match(String(params.system && JSON.stringify(params.system)), /# Workflows[\s\S]*- cleanup \(Cut out pauses\)/, "the workflow is listed in Claude's instructions");
      return { content: [{ type: "tool_use", id: "t1", name: "workflow_open", input: { id: "cleanup" } }] };
    },
    (params) => {
      assert.match(lastToolResults(params)[0]!.content, /^This workflow comes with Vibe Editor\.[\s\S]*cleanup_plan/);
      return { content: [{ type: "tool_use", id: "t2", name: "sequence_read", input: {} }] };
    },
    (params) => {
      const body = lastToolResults(params)[0]!.json as Body;
      clipId = body.tracks.find((t) => t.kind === "video" && t.trackIndex === 0)!.clips.find((c) => c.name === "Gameplay farm.mp4")!.clipId;
      return { content: [{ type: "tool_use", id: "t3", name: "cleanup_plan", input: { clipId, keepSeconds: 0.2 } }] };
    },
    (params) => {
      const plan = lastToolResults(params)[0]!.json as { stage: string; preparedEdit: string; what: string };
      assert.equal(plan.stage, "cut");
      assert.match(plan.what, /^2 pauses found\. This first edit only cuts .* \(8 cuts\); nothing is removed yet\.$/);
      return { content: [{ type: "tool_use", id: "t4", name: "timeline_edit", input: { title: "Cut at the pauses", prepared: plan.preparedEdit } }] };
    },
    (params) => {
      assert.match(lastToolResults(params)[0]!.content, /"status":"APPLIED"/);
      return { content: [{ type: "tool_use", id: "t5", name: "cleanup_plan", input: { clipId, keepSeconds: 0.2 } }] };
    },
    (params) => {
      const plan = lastToolResults(params)[0]!.json as { stage: string; preparedEdit: string; what: string; warnings: string[] };
      assert.equal(plan.stage, "remove", JSON.stringify(plan));
      assert.match(plan.what, /^Removes 2 pauses \(4 pieces across the tracks\), 4\.2 seconds in all, and slides what follows to the left\.$/);
      assert.ok(plan.warnings.some((w) => /^V2 is not moved/.test(w)) && plan.warnings.some((w) => /^Markers after the first cut/.test(w)), "what will no longer line up is said");
      prepared = plan.preparedEdit;
      return { content: [{ type: "tool_use", id: "t6", name: "timeline_edit", input: { title: "Remove 2 pauses", prepared } }] };
    },
    (params) => {
      assert.match(lastToolResults(params)[0]!.content, /WAITING FOR THE PERSON/);
      return { content: [{ type: "text", text: "I cut the clip at 2 pauses. Removing them takes out 4.2 seconds; say yes to go ahead." }] };
    },
  );
  const chat = await say("Cut out the pauses in the farm gameplay");
  assert.deepEqual(chat.items.map((i) => i.kind), ["user", "edit", "confirm", "assistant"], JSON.stringify(chat.items.at(-1)) + scriptError);
  const [cut] = only(chat, "edit");
  assert.deepEqual([cut!.status, cut!.title], ["applied", "Cut at the pauses"]);
  // 30–32 s of the file is 24–26 on the timeline (the clip shows the file from 20 s at 14 s); 0.2 s is kept each side
  assert.deepEqual((await spans(premiere, "V1")).slice(1, 4), [["Gameplay farm.mp4", 14, 24.2], ["Gameplay farm.mp4", 24.2, 25.8], ["Gameplay farm.mp4", 25.8, 52]]);
  assert.equal((await spans(premiere, "V1")).length, before.v1.length + 4);
  const [question] = only(chat, "confirm");
  assert.equal(question!.status, "waiting");
  assert.deepEqual(question!.steps.filter((s) => s.destructive).length, 4, "the four silent pieces");
  assert.ok(question!.steps.length > 4, "and the moves that close the gaps");
  assert.equal(bridge.history.get(cut!.recordId)!.approvedBy, "policy");

  const done = await act(clientMessage("ui.chat.confirm", { planId: question!.planId, revision: question!.revision, approve: true }), (c) => only(c, "confirm")[0]?.status === "applied" && only(c, "edit").length === 2);
  const after = await spans(premiere, "V1");
  assert.deepEqual(after, [
    ["Gameplay intro.mp4", 0, 14], ["Gameplay farm.mp4", 14, 24.2], ["Gameplay farm.mp4", 24.2, 50.4], ["Gameplay farm.mp4", 50.4, 55.6], ["Gameplay farm.mp4", 55.6, 77.3], ["Gameplay cave.mp4", 77.3, 105.8], ["Outro.mp4", 105.8, 119.8],
  ]);
  assert.deepEqual(await spans(premiere, "A1"), after, "picture and sound were cut together");
  assert.deepEqual(await spans(premiere, "V2"), before.v2, "other tracks were left alone, as the warning said");
  const removal = only(done, "edit")[1]!;
  assert.equal(bridge.history.get(removal.recordId)!.approvedBy, "person");
  assert.ok(bridge.history.get(removal.recordId)!.operations.every((o) => o.verified));

  // Restore on the removal, then on the cuts: the timeline is as it was
  await act(clientMessage("ui.chat.undo", { recordId: removal.recordId }), (c) => only(c, "edit")[1]?.status === "undone");
  await act(clientMessage("ui.chat.undo", { recordId: cut!.recordId }), (c) => only(c, "edit")[0]?.status === "undone");
  assert.deepEqual({ v1: await spans(premiere, "V1"), a1: await spans(premiere, "A1"), v2: await spans(premiere, "V2") }, before);
});

test("the settings list the workflows; switching one off removes it from Claude's next reply, and it stays off after a restart of the chat", async () => {
  const { say, engine } = await setup();
  const status = bridge.chat.status();
  assert.deepEqual(status.workflows.map((w) => [w.id, w.builtIn, w.enabled, w.available]), [["captions", true, true, false], ["chapters", true, true, false], ["cleanup", true, true, true], ["highlights", true, true, true], ["sound", true, true, false], ["sync", true, true, true], ["zoom", true, true, true]]);
  assert.match(status.workflows[0]!.reason!, /not set up on this computer/);

  steps.push((params) => {
    assert.ok(toolNames(params).includes("cleanup_plan") && toolNames(params).includes("workflow_open"));
    return { content: [{ type: "text", text: "Hello." }] };
  });
  await say("hi");

  const off = await engine(clientMessage("ui.workflow.set", { id: "cleanup", enabled: false }), (s) => s.workflows.find((w) => w.id === "cleanup")?.enabled === false);
  assert.equal(off.workflows.find((w) => w.id === "zoom")!.enabled, true);
  const tool = (name: string) => bridge.chat.tools().find((t) => t.name === name)!;
  assert.deepEqual([tool("cleanup.plan").available, tool("cleanup.plan").reason], [false, "Its workflow is switched off in Settings."]);
  assert.deepEqual([tool("captions.make").available, tool("captions.make").reason], [false, "It is not set up on this computer (see the setup guide)."], "a tool whose helper program is missing is not shown as usable");
  assert.deepEqual([tool("clip.move").available, tool("clip.move").reason], [true, null]);
  steps.push((params) => {
    assert.ok(!toolNames(params).includes("cleanup_plan"), "its helper is gone");
    assert.ok(toolNames(params).includes("motion_plan"));
    const system = JSON.stringify(params.system);
    assert.doesNotMatch(system, /- cleanup \(/);
    assert.match(system, /- zoom \(Zooms and fades\)/);
    return { content: [{ type: "text", text: "Hello again." }] };
  });
  await say("hi again");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, "packs.json"), "utf8")), { cleanup: false });

  await engine(clientMessage("ui.workflow.set", { id: "cleanup", enabled: true }), (s) => s.workflows.find((w) => w.id === "cleanup")?.enabled === true);
});

test("pressing the pauses tool does the whole job: no message, no question, no Claude, and one Undo", async () => {
  const { premiere, act } = await setup();
  const before = { v1: await spans(premiere, "V1"), a1: await spans(premiere, "A1"), v2: await spans(premiere, "V2") };
  const done = await act(clientMessage("ui.tool.press", { tool: "workflow:cleanup", language: "ar" }), (chat) => !chat.busy && chat.press !== null && chat.press.status !== "working");
  assert.equal(done.press!.status, "done", JSON.stringify(done.items.at(-1)));
  assert.equal(requests.length, 0, "Claude was not needed");
  assert.equal(only(done, "user").length, 0);
  assert.equal(only(done, "confirm").length, 0);
  assert.match(only(done, "notice").at(-1)!.text, /^\d+ pauses cut, [\d.]+ seconds shorter\.$/);
  const edits = only(done, "edit");
  assert.equal(edits.length, 1, "however many steps it took, one line");
  assert.deepEqual(done.press!.items, [edits[0]!.id, only(done, "notice").at(-1)!.id]);
  assert.notDeepEqual(await spans(premiere, "V1"), before.v1);

  await act(clientMessage("ui.chat.undo", { recordId: edits[0]!.recordId }), (chat) => only(chat, "edit")[0]?.status === "undone");
  assert.deepEqual({ v1: await spans(premiere, "V1"), a1: await spans(premiere, "A1"), v2: await spans(premiere, "V2") }, before);
});

test("pressing a tool that needs judgement hands Claude a finished order, and nothing is written in the person's name", async () => {
  const { act } = await setup();
  steps.push({ content: [{ type: "text", text: "تم." }] });
  const done = await act(clientMessage("ui.tool.press", { tool: "sequence.read", language: "ar" }), (chat) => !chat.busy && chat.press?.status === "done");
  assert.equal(only(done, "user").length, 0);
  assert.equal(only(done, "assistant").at(-1)!.text, "تم.");
  assert.match(JSON.stringify(requests[0]!.messages), /The person pressed the button[\s\S]*Arabic/);
  assert.ok(toolNames(requests[0]!).includes("person_ask"));
});

test("pressing captions asks first; the answers go back to the tool, not to Claude; Premiere's own transcription is explained, not faked", async () => {
  const { act } = await setup(FEATURES_CEP);
  const asked = await act(clientMessage("ui.tool.press", { tool: "captions.place", language: "en" }), (chat) => !chat.busy && chat.press?.status === "waiting");
  const card = only(asked, "questions").at(-1)!;
  assert.equal(card.fixed, true);
  assert.deepEqual(card.questions[0]!.options.map((o) => o.label), ["Whisper, fast", "Premiere's own transcription"]);
  const done = await act(clientMessage("ui.chat.answer", { itemId: card.id, answers: [{ chosen: [1], text: "" }, { chosen: [0], text: "" }] }), (chat) => !chat.busy && chat.press?.status === "done");
  assert.match(only(done, "notice").at(-1)!.text, /export them as an SRT file/);
  assert.equal(requests.length, 0);
  assert.equal(only(done, "user").length, 0);
});

test("an attached SRT becomes an editable caption track in Premiere", async () => {
  const { act } = await setup(FEATURES_CEP);
  const body = "1\r\n00:00:01,000 --> 00:00:03,000\r\n<i>Hello</i> there\r\n\r\n2\r\n00:00:04,000 --> 00:00:06,000\r\nSecond line\r\n";
  const upload = await fetch(`http://127.0.0.1:${bridge.port}/api/attachments`, { method: "POST", headers: { Authorization: `Bearer ${await tokenFor("ui")}`, "X-Vibe-Filename": "mine.srt", "Content-Type": "text/plain" }, body });
  assert.equal(upload.ok, true);
  const asked = await act(clientMessage("ui.tool.press", { tool: "captions.place", language: "en" }), (chat) => !chat.busy && chat.press?.status === "waiting");
  const card = only(asked, "questions").at(-1)!;
  assert.deepEqual(card.questions[0]!.options[0], { label: "The attached subtitle file", detail: "mine.srt" });
  const done = await act(clientMessage("ui.chat.answer", { itemId: card.id, answers: [{ chosen: [0], text: "" }, { chosen: [0], text: "" }] }), (chat) => !chat.busy && chat.press !== null && chat.press.status !== "working");
  assert.equal(done.press!.status, "done", JSON.stringify(done.items.at(-1)));
  assert.equal(only(done, "edit").at(-1)!.status, "applied");
});

test("a title asked for in the chat becomes Premiere text, and changing it keeps its style", async () => {
  const { premiere, say } = await setup(FEATURES_CEP);
  let snapshotVersion = 0;
  const edit = (id: string, operation: object) => ({ content: [{ type: "tool_use" as const, id, name: "timeline_edit", input: { title: "Title", snapshotVersion, operations: [operation] } }] });
  const track = (await premiere.readSnapshot()).sequence!.videoTracks.at(-1)!.index;
  steps.push(
    (params) => {
      assert.match(JSON.stringify(params.system), /EVERYTHING IS BUILT IN PREMIERE/);
      assert.ok(toolNames(params).includes("fonts_list"));
      return { content: [{ type: "tool_use", id: "t0", name: "sequence_read", input: {} }] };
    },
    (params) => {
      snapshotVersion = (lastToolResults(params)[0]!.json as { snapshotVersion: number }).snapshotVersion;
      return edit("t1", { type: "text.place", text: "مرحبا", trackIndex: track, start: 300, duration: 3, style: { color: "#ffcc00" }, enter: "pop" });
    },
    (params) => {
      assert.match(lastToolResults(params)[0]!.content, /"status":"APPLIED"/);
      return { content: [{ type: "tool_use", id: "t2", name: "sequence_read", input: {} }] };
    },
    (params) => {
      const body = lastToolResults(params)[0]!.json as { snapshotVersion: number; tracks: Array<{ clips: Array<{ clipId: string; text?: string; textStyleAsPlaced?: { color: string }; enter?: string }> }> };
      const placed = body.tracks.flatMap((t) => t.clips).find((c) => c.text === "مرحبا")!;
      assert.deepEqual([placed.textStyleAsPlaced!.color, placed.enter], ["#ffcc00", "pop"]);
      snapshotVersion = body.snapshotVersion;
      return edit("t3", { type: "text.place", text: "أهلا", trackIndex: track, start: 300, duration: 2, style: { size: 200 }, replaceClipId: placed.clipId });
    },
    (params) => {
      assert.match(lastToolResults(params)[0]!.content, /"status":"APPLIED"/);
      return { content: [{ type: "text", text: "تم." }] };
    },
  );
  const chat = await say("حط عنوان");
  assert.equal(only(chat, "edit").length, 2, JSON.stringify(chat.items).slice(0, 1500));
  assert.equal(only(chat, "graphic").length, 0);
  assert.deepEqual((await spans(premiere, `V${track + 1}`)).filter((c) => Number(c[1]) === 300), [["أهلا", 300, 302]]);
  assert.deepEqual(made.map((one) => [one.style.color, one.style.size, one.enter]), [["#ffcc00", undefined, "pop"], ["#ffcc00", 200, "pop"]]);
});
