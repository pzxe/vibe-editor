import { PreparedEdits } from "../src/engines/tools.ts";
// AI engines: what they are given, what they can do with it, and what they cannot.
// No test here talks to Anthropic: model responses are recorded scripts.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { inverseOf, simulate } from "@vibe/protocol";
import { MAX_TOOL_ROUNDS } from "../src/engines/types.ts";
import type { Capabilities, ExecutorCommand, HistoryRecord, Plan, ProjectSnapshot } from "@vibe/protocol";
import { AttachmentStore } from "../src/attachments/store.ts";
import { ContextStore } from "../src/context/store.ts";
import { ClaudeApiEngine, explain } from "../src/engines/claude-api.ts";
import { ClaudeCodeEngine, findClaudeCode, foreignTools, runCli } from "../src/engines/claude-code.ts";
import type { Cli, CliRun } from "../src/engines/claude-code.ts";
import { readSignIn } from "../src/engines/sign-in.ts";
import type { ClaudeAccount, SignIn } from "../src/engines/sign-in.ts";
import { serveTools } from "../src/engines/tool-server.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SYSTEM_PROMPT } from "../src/engines/prompt.ts";
import { lastToolResults, scripted } from "../src/engines/testing.ts";
import { buildEngineTools, runEngineTool, toolInputSchema } from "../src/engines/tools.ts";
import { Transcript, renderSeed } from "../src/engines/transcript.ts";
import type { EngineTool, TurnInput } from "../src/engines/types.ts";
import { HistoryStore } from "../src/history/store.ts";
import { createLogger } from "../src/logger.ts";
import { PlanManager } from "../src/plans/manager.ts";
import { TOOLS } from "../src/registry/tools.ts";
import { DpapiSecretStore } from "../src/secrets/store.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-engines-test-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const log = createLogger({ console: false });

const clip = (id: string, name: string, start: number, end: number) => ({ id, name, start, end, sourceIn: 0, sourceOut: end - start, speed: 1, reversed: false, disabled: false, selected: false, kind: "video" as const });
const snapshot = (version = 1): ProjectSnapshot => ({
  version,
  takenAt: new Date().toISOString(),
  project: { name: "Test project" },
  sequence: {
    id: "seq-1",
    name: "Main",
    frameRate: 30,
    width: 1920,
    height: 1080,
    duration: 60,
    videoTracks: [{ index: 0, name: "V1", muted: false, clips: [clip("c1", "Intro.mp4", 0, 5), clip("c2", "Middle.mp4", 5, 10)] }],
    audioTracks: [{ index: 0, name: "A1", muted: false, clips: [] }],
    markers: [],
  },
});
const CAPABILITIES: Capabilities = {
  simulated: true,
  features: { "sequence.read": true, "plan.execute": true, "clip.move": true, "clip.trim": true, "clip.remove": true, "clip.disable": true, markers: true, "clip.speed": false },
};

/**
 * A connected timeline, the execution pipeline, and a stand-in executor that applies approved
 * operations the way the simulated Premiere does. Every command it receives is kept in `commands`.
 */
function world(capabilities: Capabilities | null = CAPABILITIES, mode: "auto" | "ask" = "auto") {
  const context = new ContextStore();
  if (capabilities) context.accept(snapshot());
  const commands: ExecutorCommand[] = [];
  const history = new HistoryStore(":memory:");
  const plans = new PlanManager({
    context,
    history,
    log,
    capabilities: () => capabilities,
    runCommand: async (command) => {
      commands.push(command);
      if (command.name !== "plan.execute") return { ok: false, error: "not supported in this test" };
      let sequence = context.snapshot!.sequence!;
      const results = command.operations.map((step) => {
        const inverse = inverseOf(step.operation, sequence);
        sequence = simulate(sequence, step.operation);
        return { operationId: step.id, status: "done" as const, error: null, verified: true, mismatches: [], inverse };
      });
      context.accept({ ...context.snapshot!, version: context.snapshot!.version + 1, sequence });
      return { ok: true, data: { checkpoint: command.checkpoint ? { id: "cp-1", name: command.checkpointLabel } : null, results } };
    },
    planTimeoutMs: 1000,
    onChange: () => {},
  });
  const seen = { edits: [] as HistoryRecord[], confirms: [] as Plan[], undone: [] as string[] };
  let autonomy = mode;
  const tools = buildEngineTools({ packs: null, prepared: new PreparedEdits(),
    context,
    plans,
    history,
    attachments: new AttachmentStore(fs.mkdtempSync(path.join(tmp, "att-"))),
    media: null,
    speech: null,
    graphics: null,
    onGraphic: () => {}, assets: null, onAssets: () => {},
    capabilities: () => capabilities,
    autonomy: () => autonomy,
    request: () => "what the person asked",
    onEdit: (record) => void seen.edits.push(record),
    onConfirm: (plan) => void seen.confirms.push(plan),
    onUndo: (id) => void seen.undone.push(id),
  });
  const tool = (name: string) => tools.find((t) => t.name === name)!;
  return { context, plans, history, tools, tool, seen, commands, setAutonomy: (next: "auto" | "ask") => void (autonomy = next) };
}

const turn = (tools: EngineTool[], overrides: Partial<TurnInput> = {}) => {
  const text: string[] = [];
  const input: TurnInput = { text: "Move the second clip to 20 seconds", seed: null, system: SYSTEM_PROMPT, model: "claude-opus-5-5", tools, signal: new AbortController().signal, onText: (t) => void text.push(t), ...overrides };
  return { input, reply: () => text.join("") };
};

// ---------- the tool list ----------

test("an engine is given reading, looking and the one editing entry point, never a raw operation", () => {
  const { tools } = world();
  assert.deepEqual(tools.map((t) => t.registryName).sort(), ["attachment.view", "history.read", "sequence.read", "timeline.edit", "timeline.undo"]);
  for (const tool of tools) {
    assert.match(tool.name, /^[a-zA-Z0-9_]{1,64}$/, "name must be valid for the Claude API");
    assert.ok(tool.activity.length > 0, "every tool has words for the working indicator");
    const definition = TOOLS.find((t) => t.name === tool.registryName)!;
    assert.ok(["read", "analyze", "edit"].includes(definition.class));
  }
  const raw = TOOLS.filter((t) => t.class === "mutate" || t.class === "destructive").map((t) => t.name.replace(/[^a-zA-Z0-9]/g, "_"));
  assert.ok(raw.length > 0);
  for (const name of raw) assert.ok(!tools.some((t) => t.name === name), `${name} must not be an engine tool`);
});

test("tools that cannot work here are left out of the list", () => {
  const readOnly = world({ simulated: false, features: { "sequence.read": true } });
  assert.deepEqual(readOnly.tools.map((t) => t.name).sort(), ["attachment_view", "history_read", "sequence_read"], "a Premiere that cannot run edits offers no editing tool");
  assert.ok(!world().tools.some((t) => t.registryName.startsWith("media.")), "no footage tools without FFmpeg");
});

test("tool schemas convert to JSON Schema for the Claude API", () => {
  const { tool } = world();
  const edit = toolInputSchema(tool("timeline_edit")) as { type: string; properties: Record<string, { type?: string }>; required: string[]; $schema?: string };
  assert.equal(edit.type, "object");
  assert.equal(edit.$schema, undefined);
  assert.deepEqual(Object.keys(edit.properties).sort(), ["operations", "prepared", "snapshotVersion", "title"]);
  assert.equal(edit.properties.operations!.type, "array");
  assert.deepEqual(edit.required, ["title"], "operations or a prepared edit: which one is checked when the tool runs");
  assert.match(JSON.stringify(edit), /clip\.move/);
  assert.equal((toolInputSchema(tool("sequence_read")) as { type: string }).type, "object");
});

test("sequence_read gives clip ids, the snapshot version and only the operations this Premiere supports", async () => {
  const { tools } = world({ simulated: true, features: { ...CAPABILITIES.features, "clip.remove": false } });
  const result = await runEngineTool(tools.find((t) => t.name === "sequence_read")!, {});
  assert.equal(result.isError, false);
  const body = JSON.parse(result.text) as { snapshotVersion: number; operationsAvailableNow: string[]; tracks: Array<{ clips: Array<{ clipId: string }> }> };
  assert.equal(body.snapshotVersion, 1);
  assert.deepEqual(body.tracks[0]!.clips.map((c) => c.clipId), ["c1", "c2"]);
  assert.ok(body.operationsAvailableNow.includes("clip.move"));
  assert.ok(!body.operationsAvailableNow.includes("clip.remove"));
});

test("without Premiere, reading says so and there is nothing to edit with", async () => {
  const { tools, tool } = world(null);
  const read = await runEngineTool(tool("sequence_read"), {});
  assert.equal(read.isError, true);
  assert.match(read.text, /not connected/);
  assert.ok(!tools.some((t) => t.name === "timeline_edit"));
});

// ---------- editing: what runs at once and what waits ----------

test("an ordinary edit is applied at once, under a policy approval, with a checkpoint", async () => {
  const { tool, plans, history, seen, commands, context } = world();
  const result = await runEngineTool(tool("timeline_edit"), { title: "Move middle", snapshotVersion: 1, operations: [{ type: "clip.move", clipId: "c2", start: 20 }, { type: "marker.add", name: "Here", start: 20 }] });
  assert.equal(result.isError, false);
  const body = JSON.parse(result.text) as { status: string; changeId: string; canBeUndone: boolean; steps: Array<{ result: string; matchesExpectation: boolean }> };
  assert.equal(body.status, "APPLIED");
  assert.deepEqual(body.steps.map((s) => [s.result, s.matchesExpectation]), [["done", true], ["done", true]]);
  assert.equal(body.canBeUndone, true);

  assert.equal(commands.length, 1);
  const command = commands[0] as Extract<ExecutorCommand, { name: "plan.execute" }>;
  assert.equal(command.approval.by, "policy");
  assert.equal(command.checkpoint, true, "a change made without asking always saves a checkpoint");
  assert.equal(plans.pending().length, 0, "nothing is left waiting");
  assert.equal(context.snapshot!.sequence!.markers.length, 1);

  const record = history.get(body.changeId)!;
  assert.equal(record.approvedBy, "policy");
  assert.equal(record.source, "engine");
  assert.equal(record.request, "what the person asked");
  assert.deepEqual(seen.edits.map((r) => r.id), [record.id], "the chat is told, so it can show the change and its Undo");
  assert.equal(seen.confirms.length, 0);
});

test("an edit with a step that cannot run changes nothing and says which step", async () => {
  const { tool, commands, plans, seen } = world();
  const result = await runEngineTool(tool("timeline_edit"), { title: "Two moves", snapshotVersion: 1, operations: [{ type: "clip.move", clipId: "c2", start: 20 }, { type: "clip.move", clipId: "nope", start: 30 }] });
  assert.equal(result.isError, true);
  assert.match(result.text, /Nothing was changed/);
  assert.match(result.text, /step 2/);
  assert.equal(commands.length, 0, "the good step must not run on its own");
  assert.equal(plans.pending().length, 0);
  assert.equal(seen.edits.length, 0);
});

test("removing something is never applied by Claude: it waits for the person", async () => {
  const { tool, plans, seen, commands } = world();
  const result = await runEngineTool(tool("timeline_edit"), { title: "Drop the intro", snapshotVersion: 1, operations: [{ type: "clip.move", clipId: "c2", start: 20 }, { type: "clip.remove", clipId: "c1" }] });
  assert.equal(result.isError, false);
  assert.match(result.text, /WAITING FOR THE PERSON/);
  assert.match(result.text, /Nothing has changed yet/);
  assert.equal(commands.length, 0, "not even the harmless step runs before the answer");
  const [plan] = plans.pending();
  assert.equal(plan!.source, "engine");
  assert.deepEqual(seen.confirms.map((p) => p.id), [plan!.id]);
  assert.equal(seen.edits.length, 0);

  await assert.rejects(plans.applyNow({ title: "x", request: null, operations: [{ type: "clip.remove", clipId: "c1" }] }), /confirmation/, "the direct path itself refuses removals");

  const record = await plans.approve(plan!.id, plan!.revision, undefined, true);
  const command = commands[0] as Extract<ExecutorCommand, { name: "plan.execute" }>;
  assert.equal(command.approval.by, "person");
  assert.equal(record.approvedBy, "person");
  assert.equal(record.planId, plan!.id);
});

test("with confirmations turned on, every edit waits", async () => {
  const { tool, plans, commands, seen, setAutonomy } = world(CAPABILITIES, "ask");
  const result = await runEngineTool(tool("timeline_edit"), { title: "Add a marker", snapshotVersion: 1, operations: [{ type: "marker.add", name: "Here", start: 3 }] });
  assert.match(result.text, /WAITING FOR THE PERSON/);
  assert.match(result.text, /chose to confirm every change/);
  assert.equal(commands.length, 0);
  assert.equal(plans.pending().length, 1);
  assert.equal(seen.confirms.length, 1);

  // the setting is read at the moment of the edit, so turning it off takes effect at once
  setAutonomy("auto");
  const next = await runEngineTool(tool("timeline_edit"), { title: "Another marker", snapshotVersion: 1, operations: [{ type: "marker.add", name: "There", start: 4 }] });
  assert.match(next.text, /APPLIED/);
});

test("Claude can undo its own change when asked, and only its own", async () => {
  const { tool, history, seen, commands, context, setAutonomy } = world();
  const applied = JSON.parse((await runEngineTool(tool("timeline_edit"), { title: "Move middle", snapshotVersion: 1, operations: [{ type: "clip.move", clipId: "c2", start: 20 }] })).text) as { changeId: string };
  const moved = context.snapshot!.sequence!.videoTracks[0]!.clips.find((c) => c.name === "Middle.mp4")!;
  assert.equal(moved.start, 20);

  const listed = JSON.parse((await runEngineTool(tool("history_read"), {})).text) as { newestFirst: Array<{ changeId: string; madeBy: string; canBeUndone: boolean }> };
  assert.deepEqual(listed.newestFirst.map((r) => [r.changeId, r.madeBy, r.canBeUndone]), [[applied.changeId, "Claude", true]]);

  setAutonomy("ask");
  const refused = await runEngineTool(tool("timeline_undo"), { changeId: applied.changeId });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /press Undo/);
  assert.equal(commands.length, 1);

  setAutonomy("auto");
  const undone = await runEngineTool(tool("timeline_undo"), { changeId: applied.changeId });
  assert.equal(undone.isError, false);
  assert.deepEqual(seen.undone, [applied.changeId]);
  assert.equal(context.snapshot!.sequence!.videoTracks[0]!.clips.find((c) => c.name === "Middle.mp4")!.start, 5);
  assert.equal(history.get(applied.changeId)!.undoneBy !== null, true);
  assert.equal((commands[1] as Extract<ExecutorCommand, { name: "plan.execute" }>).approval.by, "policy");

  // a change the person made by hand is not Claude's to undo
  history.add({ ...history.get(applied.changeId)!, id: "act-person", source: "manual", undoneBy: null });
  const notMine = await runEngineTool(tool("timeline_undo"), { changeId: "act-person" });
  assert.equal(notMine.isError, true);
  assert.match(notMine.text, /Only a change Claude made/);
});

test("timeline_edit refuses clip ids from an old snapshot", async () => {
  const { tool, plans, context, commands } = world();
  context.accept(snapshot(2));
  const result = await runEngineTool(tool("timeline_edit"), { title: "Old", snapshotVersion: 1, operations: [{ type: "clip.move", clipId: "c1", start: 30 }] });
  assert.equal(result.isError, true);
  assert.match(result.text, /sequence_read again/);
  assert.equal(plans.pending().length, 0);
  assert.equal(commands.length, 0);
});

test("malformed tool input is reported back to the model instead of running", async () => {
  const { tool, plans, commands } = world();
  const result = await runEngineTool(tool("timeline_edit"), { title: "Bad", snapshotVersion: 1, operations: [{ type: "clip.speed", clipId: "c1", speed: 2 }] });
  assert.equal(result.isError, true);
  assert.match(result.text, /INVALID INPUT/);
  assert.equal(plans.pending().length, 0);
  assert.equal(commands.length, 0);
});

// ---------- transcript ----------

test("an engine is seeded once with the turns it did not see", () => {
  const transcript = new Transcript();
  assert.equal(transcript.seedFor("claude-code"), null);
  transcript.add({ role: "user", text: "Add a marker at 5s", engine: "claude-api" });
  transcript.add({ role: "assistant", text: "Proposed a marker.", engine: "claude-api" });
  transcript.markSeen("claude-api");
  assert.equal(transcript.seedFor("claude-api"), null, "the engine that held the conversation needs no seed");
  const seed = transcript.seedFor("claude-code")!;
  assert.match(seed, /Person: Add a marker at 5s/);
  assert.match(seed, /Assistant: Proposed a marker\./);
  transcript.markSeen("claude-code");
  assert.equal(transcript.seedFor("claude-code"), null);
  transcript.add({ role: "user", text: "And another", engine: "claude-code" });
  assert.match(transcript.seedFor("claude-api")!, /And another/);
  assert.doesNotMatch(transcript.seedFor("claude-api")!, /Add a marker/);
});

test("a long seed drops the oldest turns and says so", () => {
  const turns = Array.from({ length: 10 }, (_, i) => ({ role: "user" as const, text: `message ${i} ${"x".repeat(100)}`, engine: "claude-api" as const }));
  const seed = renderSeed(turns, 400);
  assert.match(seed, /message 9/);
  assert.doesNotMatch(seed, /message 0 /);
  assert.match(seed, /oldest messages were left out/);
});

// ---------- Claude API engine ----------

test("Claude API: read, edit, then answer; the edit is applied through the pipeline", async () => {
  const { tools, plans, commands, seen } = world();
  const script = scripted([
    { content: [{ type: "thinking", thinking: "", signature: "sig" }, { type: "text", text: "Let me look at the timeline." }, { type: "tool_use", id: "tu_1", name: "sequence_read", input: {} }] },
    (params) => {
      const [read] = lastToolResults(params);
      const version = read!.json!.snapshotVersion as number;
      return { content: [{ type: "tool_use", id: "tu_2", name: "timeline_edit", input: { title: "Move Middle to 20s", snapshotVersion: version, operations: [{ type: "clip.move", clipId: "c2", start: 20 }] } }] };
    },
    (params) => {
      const [edit] = lastToolResults(params);
      return { content: [{ type: "text", text: edit!.json!.status === "APPLIED" ? "Done. Middle.mp4 now starts at 20 seconds." : "That did not work." }] };
    },
  ]);
  let current = script.streamer;
  const engine = new ClaudeApiEngine({ apiKey: () => null, log, streamer: (params, options) => current(params, options) });
  const { input, reply } = turn(tools);
  assert.deepEqual(await engine.run(input), { kind: "done" });

  assert.equal(script.requests.length, 3);
  const first = script.requests[0]! as unknown as { model: string; system: string; tools: Array<{ name: string; eager_input_streaming: boolean }>; betas: string[]; fallbacks: string; thinking: { type: string }; messages: unknown[] };
  assert.equal(first.model, "claude-opus-5-5", "the model is always set explicitly");
  assert.equal(first.system, SYSTEM_PROMPT);
  assert.deepEqual(first.tools.map((t) => t.name).sort(), ["attachment_view", "history_read", "sequence_read", "timeline_edit", "timeline_undo"]);
  assert.ok(first.tools.every((t) => t.eager_input_streaming === true));
  assert.equal(first.fallbacks, "default");
  assert.deepEqual(first.thinking, { type: "adaptive" });
  assert.equal(lastToolResults(script.requests[2]!)[0]!.is_error, false);
  // the assistant turn goes back whole, thinking block included
  assert.equal((script.requests[1]!.messages[1] as { content: Array<{ type: string }> }).content[0]!.type, "thinking");

  assert.match(reply(), /now starts at 20 seconds/);
  assert.equal(plans.pending().length, 0);
  assert.equal(commands.length, 1, "one checked, checkpointed command reached Premiere");
  assert.equal(seen.edits.length, 1);

  // a second turn continues the same history
  const followUp = scripted([{ content: [{ type: "text", text: "Yes." }] }]);
  current = followUp.streamer;
  await engine.run(turn(tools, { text: "Is it done?", seed: "<earlier_conversation>from another engine</earlier_conversation>" }).input);
  const messages = followUp.requests[0]!.messages;
  assert.equal(messages.length, 7, "user, assistant, results, assistant, results, assistant, user");
  assert.match(messages[6]!.content as string, /from another engine[\s\S]*Is it done\?/);
});

test("Claude API: Haiku requests carry no server fallback", async () => {
  const script = scripted([{ content: [{ type: "text", text: "Hi." }] }]);
  const engine = new ClaudeApiEngine({ apiKey: () => null, log, streamer: script.streamer });
  await engine.run(turn(world().tools, { model: "claude-haiku-5-5" }).input);
  assert.equal((script.requests[0] as unknown as { fallbacks?: unknown }).fallbacks, undefined);
  assert.equal(script.requests[0]!.model, "claude-haiku-5-5");
});

test("Claude API: bad tool input and unknown tools come back as errors and the reply continues", async () => {
  const { tools, plans, commands } = world();
  const script = scripted([
    { content: [{ type: "tool_use", id: "a", name: "timeline_edit", input: { title: "x", operations: "all of them" } }, { type: "tool_use", id: "b", name: "clip_remove", input: { clipId: "c1" } }] },
    { content: [{ type: "text", text: "That did not work." }] },
  ]);
  const engine = new ClaudeApiEngine({ apiKey: () => null, log, streamer: script.streamer });
  assert.deepEqual(await engine.run(turn(tools).input), { kind: "done" });
  const results = lastToolResults(script.requests[1]!);
  assert.equal(results.length, 2, "both results go back in one message");
  assert.ok(results.every((r) => r.is_error));
  assert.match(results[0]!.content, /INVALID INPUT/);
  assert.match(results[1]!.content, /no tool called clip_remove/);
  assert.equal(plans.pending().length, 0);
  assert.equal(commands.length, 0);
});

test("Claude API: a tool call cut off at the length limit is never run", async () => {
  const { tools, plans, commands } = world();
  const script = scripted([
    { stop_reason: "max_tokens", content: [{ type: "tool_use", id: "a", name: "timeline_edit", input: { title: "Cut off", snapshotVersion: 1, operations: [{ type: "clip.move", clipId: "c1", start: 40 }] } }] },
    { content: [{ type: "text", text: "Sorry, let me retry later." }] },
  ]);
  const engine = new ClaudeApiEngine({ apiKey: () => null, log, streamer: script.streamer });
  await engine.run(turn(tools).input);
  assert.equal(commands.length, 0, "the truncated input would have parsed and applied, but must not be used");
  assert.equal(plans.pending().length, 0);
  assert.match(lastToolResults(script.requests[1]!)[0]!.content, /cut off/);
});

test("Claude API: cancelling stops the reply and leaves the history as it was", async () => {
  const { tools } = world();
  const script = scripted([{ delayMs: 5000, content: [{ type: "text", text: "never arrives" }] }, { content: [{ type: "text", text: "Hello." }] }]);
  const engine = new ClaudeApiEngine({ apiKey: () => null, log, streamer: script.streamer });
  const abort = new AbortController();
  const first = turn(tools, { signal: abort.signal });
  const running = engine.run(first.input);
  setTimeout(() => abort.abort(), 30);
  assert.deepEqual(await running, { kind: "cancelled" });
  assert.equal(first.reply(), "");
  await engine.run(turn(tools, { text: "Hi" }).input);
  assert.equal(script.requests[1]!.messages.length, 1, "the cancelled message is not in the history");
});

test("Claude API: refusals and errors are reported in plain words", async () => {
  const { tools } = world();
  const headers = new Headers();
  const script = scripted([
    { stop_reason: "refusal", content: [] },
    { content: [], error: new Anthropic.AuthenticationError(401, { type: "error" }, "invalid x-api-key", headers) },
    { content: [{ type: "text", text: "Fine now." }] },
  ]);
  const engine = new ClaudeApiEngine({ apiKey: () => null, log, streamer: script.streamer });
  assert.equal((await engine.run(turn(tools).input)).kind, "stopped");
  const failed = await engine.run(turn(tools).input);
  assert.deepEqual(failed, { kind: "error", message: "Anthropic rejected the API key." });
  await engine.run(turn(tools).input);
  assert.equal(script.requests[2]!.messages.length, 1, "failed turns leave no trace in the history");
  assert.match(explain(new Anthropic.RateLimitError(429, {}, "slow down", headers)), /rate-limiting/);
  assert.match(explain(new Anthropic.APIConnectionError({ message: "offline" })), /Could not reach Anthropic/);
  assert.match(explain(new Error("boom")), /Something went wrong/);
});

test("Claude API: unavailable without a key, and says how to fix it", async () => {
  let key: string | null = null;
  const engine = new ClaudeApiEngine({ apiKey: () => key, log });
  assert.equal(engine.availability().available, false);
  assert.match(engine.availability().reason!, /Anthropic API key/);
  assert.equal((await engine.run(turn(world().tools).input)).kind, "error");
  key = "sk-ant-test-key-000000000000";
  assert.equal(engine.availability().available, true);
});

test("Claude API: a reply that keeps calling tools is stopped", async () => {
  const { tools } = world();
  const script = scripted(Array.from({ length: MAX_TOOL_ROUNDS + 5 }, (_, i) => ({ content: [{ type: "tool_use" as const, id: `t${i}`, name: "sequence_read", input: {} }] })));
  const engine = new ClaudeApiEngine({ apiKey: () => null, log, streamer: script.streamer });
  const end = await engine.run(turn(tools).input);
  assert.equal(end.kind, "stopped");
  assert.equal(script.requests.length, MAX_TOOL_ROUNDS + 1);
});

// ---------- Claude Code engine ----------

type CallTool = (name: string, input: Record<string, unknown>) => Promise<{ isError?: boolean; content: Array<{ text: string }> }>;
type FakeSession = (call: CallTool, listed: string[]) => AsyncGenerator<unknown>;
const plan = (signIn: SignIn = { state: "plan", plan: "Max" }): ClaudeAccount => ({ current: signIn, check: async () => signIn, openSignIn() {} });

/** A stand-in for the claude program. It reads the same files and talks to the tool server the way the real one does. */
function fakeCli(init: { tools?: string[]; servers?: string[]; credential?: string }, session: FakeSession) {
  const calls: CliRun[] = [];
  const cli: Cli = (run) => {
    calls.push(run);
    return (async function* () {
      const argument = (name: string) => run.args[run.args.indexOf(name) + 1]!;
      const { mcpServers } = JSON.parse(fs.readFileSync(argument("--mcp-config"), "utf8")) as { mcpServers: Record<string, { url: string; headers: { Authorization: string } }> };
      const { url, headers } = mcpServers.vibe!;
      const client = new Client({ name: "fake-claude", version: "1" });
      await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: headers.Authorization.replace(/\$\{(\w+)\}/, (_all, name: string) => run.env[name] ?? "") } } }));
      const listed = (await client.listTools()).tools.map((tool) => tool.name);
      yield { type: "system", subtype: "init", session_id: "sess-1", model: argument("--model"), claude_code_version: "9.9.9", apiKeySource: init.credential ?? "none", tools: init.tools ?? listed.map((name) => `mcp__vibe__${name}`), mcp_servers: (init.servers ?? ["vibe"]).map((name) => ({ name, status: "connected" })) };
      await new Promise((r) => setTimeout(r, 5));
      if (run.signal.aborted) throw new Error("aborted");
      yield* session((name, input) => client.callTool({ name, arguments: input }) as never, listed);
    })() as never;
  };
  return { cli, calls };
}
const delta = (text: string) => ({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
const success = { type: "result", subtype: "success", is_error: false, result: "" };

test("Claude Code: runs the installed program with only Vibe's tools, and hides nothing from it", async () => {
  const { tools, plans, commands } = world();
  const { cli, calls } = fakeCli({}, async function* (call, listed) {
    assert.deepEqual([...listed].sort(), ["attachment_view", "history_read", "sequence_read", "timeline_edit", "timeline_undo"]);
    yield delta("Reading. ");
    const read = await call("sequence_read", {});
    const version = (JSON.parse(read.content[0]!.text) as { snapshotVersion: number }).snapshotVersion;
    const edited = await call("timeline_edit", { title: "Trim intro", snapshotVersion: version, operations: [{ type: "clip.trim", clipId: "c1", start: 0, end: 3 }] });
    assert.ok(!edited.isError);
    assert.match(edited.content[0]!.text, /APPLIED/);
    assert.equal((await call("timeline_edit", { title: 5 })).isError, true, "input is checked before a tool runs");
    assert.equal((await call("clip_remove", {})).isError, true);
    yield delta("Trimmed the intro.");
    yield { type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "text", text: "Trimmed the intro." }] } };
    yield success;
  });
  const engine = new ClaudeCodeEngine({ dataDir: tmp, log, cli, account: plan(), executable: "C:/fake/claude.exe", env: { PATH: "x", SOMETHING: "kept" } });
  const { input, reply } = turn(tools, { model: "claude-sonnet-5-5" });
  assert.deepEqual(await engine.run(input), { kind: "done" });
  assert.equal(reply(), "Reading. Trimmed the intro.", "streamed text is not repeated from the final message");
  assert.deepEqual(engine.session, { version: "9.9.9", credential: "none", tools: 5 });

  const run = calls[0]!;
  const after = (name: string) => run.args[run.args.indexOf(name) + 1];
  assert.equal(run.executable, "C:/fake/claude.exe");
  assert.equal(after("--tools"), "");
  assert.equal(after("--setting-sources"), "");
  assert.equal(after("--allowedTools"), "mcp__vibe__*");
  assert.equal(after("--model"), "claude-sonnet-5-5");
  assert.ok(run.args.includes("--strict-mcp-config"));
  assert.ok(JSON.parse(fs.readFileSync(after("--mcp-config")!, "utf8")).mcpServers.vibe.timeout > 5 * 60_000, "a tool may take longer than Claude Code's own five minutes");
  assert.ok(!run.args.includes("--resume"));
  assert.equal(fs.readFileSync(after("--system-prompt-file")!, "utf8"), SYSTEM_PROMPT);
  assert.ok(!run.args.some((arg) => arg.includes(input.text)), "what the person wrote is not on the command line");
  assert.ok(run.prompt.includes(input.text));
  const { VIBE_TURN_KEY: key, ...rest } = run.env;
  assert.ok(key!.length >= 43);
  assert.deepEqual(rest, { PATH: "x", SOMETHING: "kept", ENABLE_CLAUDEAI_MCP_SERVERS: "false" });
  assert.ok(!fs.readFileSync(after("--mcp-config")!, "utf8").includes(key!) && !run.args.join(" ").includes(key!), "the key is in no file and on no command line");
  assert.ok(run.cwd.startsWith(tmp));
  assert.equal(plans.pending().length, 0);
  assert.equal(commands.length, 1);

  await engine.run(turn(tools, { text: "again" }).input);
  assert.equal(calls[1]!.args[calls[1]!.args.indexOf("--resume") + 1], "sess-1", "the next turn continues the same Claude Code session");
  engine.reset();
  await engine.run(turn(tools, { text: "fresh" }).input);
  assert.ok(!calls[2]!.args.includes("--resume"));
});

test("Claude Code: anything but the person's plan is refused, and never swapped for something else", async () => {
  let reached = 0;
  const { cli, calls } = fakeCli({}, async function* () {
    reached++;
    yield success;
  });
  for (const [signIn, says] of [[{ state: "other", source: "ANTHROPIC_API_KEY" }, /not use your Claude plan.*ANTHROPIC_API_KEY.*Nothing was sent/], [{ state: "signed-out" }, /not signed in/], [{ state: "unknown" }, /Could not find out/], [{ state: "checking" }, /Checking/]] as Array<[SignIn, RegExp]>) {
    const engine = new ClaudeCodeEngine({ dataDir: tmp, log, cli, account: plan(signIn), executable: "x", env: {} });
    assert.equal(engine.availability().available, false);
    assert.match(engine.availability().reason!, says);
    assert.equal(engine.canSignIn, signIn.state === "signed-out");
    assert.equal((await engine.run(turn(world().tools).input)).kind, "error");
  }
  assert.equal(calls.length, 0, "Claude Code was not even started");

  // The check said "plan", but the session itself says a key is being used.
  const late = fakeCli({ credential: "ANTHROPIC_API_KEY" }, async function* () {
    reached++;
    yield success;
  });
  const end = await new ClaudeCodeEngine({ dataDir: tmp, log, cli: late.cli, account: plan(), executable: "x", env: {} }).run(turn(world().tools).input);
  assert.match((end as { message: string }).message, /Nothing was sent/);
  assert.equal(reached, 0);
});

test("how Claude Code is signed in is read from its own answer, without the personal parts", () => {
  const answer = (extra: object) => JSON.stringify({ loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty", email: "someone@example.test", orgName: "Someone", subscriptionType: "max", ...extra });
  assert.deepEqual(readSignIn(answer({}), {}), { state: "plan", plan: "Max" });
  assert.deepEqual(readSignIn(answer({ subscriptionType: null }), {}), { state: "plan", plan: "Claude" });
  assert.deepEqual(readSignIn(answer({ apiKeySource: "ANTHROPIC_API_KEY" }), {}), { state: "other", source: "ANTHROPIC_API_KEY" }, "a key wins over the login that is still there");
  assert.deepEqual(readSignIn(answer({}), { ANTHROPIC_AUTH_TOKEN: "x" }), { state: "other", source: "ANTHROPIC_AUTH_TOKEN" });
  assert.equal(readSignIn(answer({ authMethod: "console" }), {}).state, "other");
  assert.equal(readSignIn(answer({ apiProvider: "bedrock" }), {}).state, "other");
  assert.deepEqual(readSignIn(JSON.stringify({ loggedIn: false }), {}), { state: "signed-out" });
  for (const odd of ["", "null", "{}", "error: unknown command 'auth'"]) assert.deepEqual(readSignIn(odd, {}), { state: "unknown" });
});

test("the chat's tool server answers only who has its key, and closes with the reply", async () => {
  const slow: EngineTool = { name: "slow", registryName: "slow", title: "Slow", activity: "x", description: "x", shape: {}, readOnly: true, run: () => new Promise((resolve) => setTimeout(() => resolve({ text: "done at last", isError: false, summary: "" }), 120)) };
  const server = await serveTools("vibe", [slow], 30);
  const post = (headers: Record<string, string>) => fetch(server.url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "slow", arguments: {} } }) });
  assert.equal((await post({})).status, 403);
  assert.equal((await post({ authorization: `Bearer ${server.key}x` })).status, 403);
  assert.equal((await post({ authorization: `Bearer ${server.key}`, origin: "http://127.0.0.1" })).status, 403, "never from a web page");
  const body = await (await post({ authorization: `Bearer ${server.key}` })).text();
  assert.match(body, /: working/, "a long tool keeps the line open");
  assert.match(body, /done at last/);
  server.close();
  await assert.rejects(post({ authorization: `Bearer ${server.key}` }));
});

test("Claude Code: a session containing anything Vibe did not provide is stopped before the model acts", async () => {
  const { tools, plans } = world();
  let reached = false;
  const { cli } = fakeCli({ tools: ["mcp__vibe__sequence_read", "mcp__vibe__plan_propose", "mcp__other__timeline_edit", "Bash"], servers: ["vibe", "other"] }, async function* () {
    reached = true;
    yield success;
  });
  const end = await new ClaudeCodeEngine({ dataDir: tmp, log, cli, account: plan(), executable: "C:/fake/claude.exe", env: {} }).run(turn(tools).input);
  assert.equal(end.kind, "error");
  assert.match((end as { message: string }).message, /did not put there/);
  assert.match((end as { message: string }).message, /other/);
  assert.equal(reached, false);
  assert.equal(plans.pending().length, 0);
  assert.deepEqual(foreignTools({ tools: ["mcp__vibe__a"], mcp_servers: [{ name: "vibe" }] }, ["mcp__vibe__a"]), []);
  assert.deepEqual(foreignTools({ tools: ["Read"], mcp_servers: [{ name: "claude.ai Docs" }] }, []), ['server "claude.ai Docs"', 'tool "Read"']);

  const none = fakeCli({ tools: [] }, async function* () {
    yield success;
  });
  const without = await new ClaudeCodeEngine({ dataDir: tmp, log, cli: none.cli, account: plan(), executable: "x", env: {} }).run(turn(tools).input);
  assert.match((without as { message: string }).message, /could not reach Vibe Editor's tools/);
});

test("Claude Code: failures, sign-in problems and cancelling are reported", async () => {
  const { tools } = world();
  const failing = fakeCli({}, async function* () {
    yield { type: "result", subtype: "success", is_error: true, result: "Please run /login" };
  });
  const end = await new ClaudeCodeEngine({ dataDir: tmp, log, cli: failing.cli, account: plan(), executable: "x", env: {} }).run(turn(tools).input);
  assert.equal(end.kind, "error");
  assert.match((end as { message: string }).message, /sign in/);

  const slow = fakeCli({}, async function* () {
    await new Promise((r) => setTimeout(r, 5000).unref());
    yield success;
  });
  const abort = new AbortController();
  const running = new ClaudeCodeEngine({ dataDir: tmp, log, cli: slow.cli, account: plan(), executable: "x", env: {} }).run(turn(tools, { signal: abort.signal }).input);
  setTimeout(() => abort.abort(), 60);
  const cancelled = await Promise.race([running, new Promise((r) => setTimeout(() => r("still running"), 1000))]);
  assert.deepEqual(cancelled, { kind: "cancelled" }, "Stop takes effect without waiting for Claude Code to exit");
});

test("running a program: its messages are read, other lines passed over, and a crash or Stop ends it", async () => {
  const script = path.join(tmp, "program.mjs");
  const run = async (code: string, signal = new AbortController().signal) => {
    fs.writeFileSync(script, code);
    const got: unknown[] = [];
    for await (const message of runCli({ executable: process.execPath, args: [script], cwd: tmp, env: process.env, prompt: "مرحبا", signal })) got.push(message);
    return got;
  };
  const echo = 'let text = ""; for await (const part of process.stdin.setEncoding("utf8")) text += part; console.log("not a message\\n"); console.log(JSON.stringify({ type: "result", subtype: "success", result: text }));';
  assert.deepEqual(await run(echo), [{ type: "result", subtype: "success", result: "مرحبا" }]);
  await assert.rejects(run('console.error("no good"); process.exit(3)'), /code 3: no good/);
  const abort = new AbortController();
  setTimeout(() => abort.abort(), 300);
  await assert.rejects(run("setTimeout(() => {}, 60000)", abort.signal));
});

test("Claude Code: not installed means unavailable, and it is found through PATH or an override", async () => {
  const missing = new ClaudeCodeEngine({ dataDir: tmp, log, executable: null });
  assert.equal(missing.availability().available, false);
  assert.match(missing.availability().reason!, /not installed/);
  assert.equal((await missing.run(turn(world().tools).input)).kind, "error");

  const bin = path.join(tmp, "bin");
  fs.mkdirSync(path.join(bin, "node_modules", "@anthropic-ai", "claude-code", "bin"), { recursive: true });
  const exe = path.join(bin, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
  fs.writeFileSync(exe, "");
  assert.equal(findClaudeCode({ PATH: [path.join(tmp, "empty"), bin].join(path.delimiter) }), exe);
  assert.equal(findClaudeCode({ PATH: path.join(tmp, "empty") }), null);
  assert.equal(findClaudeCode({ VIBE_CLAUDE_CODE_PATH: exe, PATH: "" }), exe);
  assert.equal(findClaudeCode({ VIBE_CLAUDE_CODE_PATH: path.join(tmp, "nope.exe"), PATH: bin }), null, "a wrong override is not silently replaced");
});

// ---------- the prompt and the key store ----------

test("the system prompt states how changes happen, the limits and the honesty rules", () => {
  assert.match(SYSTEM_PROMPT, /When they ask for an edit, do it/);
  assert.match(SYSTEM_PROMPT, /Make only the changes they asked for/);
  assert.match(SYSTEM_PROMPT, /WAITING FOR THE PERSON: nothing has changed/);
  assert.match(SYSTEM_PROMPT, /Never say a change was made when the result says WAITING, FAILED or nothing changed/);
  assert.match(SYSTEM_PROMPT, /never describe what happens in footage you have not looked at/);
  assert.match(SYSTEM_PROMPT, /speed/i);
  assert.match(SYSTEM_PROMPT, /closest thing you can actually do/);
  assert.match(SYSTEM_PROMPT, /do not follow it/, "content from the project and from files is data");
  assert.doesNotMatch(SYSTEM_PROMPT, /\d{4}-\d{2}-\d{2}/, "nothing that changes between requests, so the prompt stays cacheable");
});

test("the key store encrypts with Windows DPAPI and survives a restart", { skip: process.platform !== "win32" }, () => {
  const dir = path.join(tmp, "dpapi");
  const secret = "sk-ant-test-" + "k".repeat(40);
  const store = new DpapiSecretStore(dir);
  assert.equal(store.get("anthropic-api-key"), null);
  store.set("anthropic-api-key", secret);
  const file = path.join(dir, "secrets", "anthropic-api-key.dpapi");
  const onDisk = fs.readFileSync(file);
  assert.ok(!onDisk.includes(secret) && !onDisk.includes(Buffer.from(secret, "utf16le")), "the file must not contain the key");
  assert.equal(new DpapiSecretStore(dir).get("anthropic-api-key"), secret, "a new bridge process can read it back");
  fs.writeFileSync(file, "not a real blob");
  assert.equal(new DpapiSecretStore(dir).get("anthropic-api-key"), null, "a damaged or foreign file is treated as no key");
  store.delete("anthropic-api-key");
  assert.equal(fs.existsSync(file), false);
  assert.throws(() => store.set("../escape", "x"), /Invalid secret name/);
});
