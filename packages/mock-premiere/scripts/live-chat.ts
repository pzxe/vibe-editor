// Live check of the whole chat with the Claude Code installed on this computer:
// a real bridge on a spare port, the simulated Premiere, and one real request.
//
//   pnpm live "Move the reaction cam to 100 seconds"
//   pnpm live "What happens in this video?" path\to\clip.mp4
//
// It uses your Claude plan (default model: Haiku; set VIBE_LIVE_MODEL to change it), reads no
// credentials, keeps its data in a temporary folder and edits only the simulated timeline.
// Set VIBE_LIVE_ANSWER=yes or no to answer a confirmation Claude asks for.
// Set VIBE_LIVE_ASK=1 to run with "Ask me before every change" switched on.
// Graphics are rendered for real when Chrome or Edge and FFmpeg are installed.
// Set VIBE_SIM_MEDIA="clip name=path;..." to give simulated clips real media files.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import { startBridge } from "@vibe/bridge";
import { loadConfig } from "@vibe/bridge/config";
import { ClaudeApiEngine, ClaudeCodeEngine } from "@vibe/bridge/engines";
import { createLogger } from "@vibe/bridge/logger";
import { MemorySecretStore } from "@vibe/bridge/secrets";
import { ExecutorSession } from "@vibe/executor-core";
import { clientMessage, parseServerMessage } from "@vibe/protocol";
import type { ChatState, ServerMessage } from "@vibe/protocol";
import { BridgeClient } from "@vibe/protocol/client";
import { SimulatedPremiere, mediaFromEnv } from "../src/model.ts";

const [request, ...files] = process.argv.slice(2);
if (!request) {
  console.error('Usage: pnpm live "what to ask Claude" [file to attach] ...');
  process.exit(2);
}
const model = process.env.VIBE_LIVE_MODEL ?? "claude-haiku-5-5";
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-live-"));
const log = createLogger({ dir: path.join(dataDir, "logs"), console: false });
const bridge = await startBridge({ host: "127.0.0.1", port: 0, dataDir, uiDir: dataDir, allowedOrigins: [], authTimeoutMs: 2000, commandTimeoutMs: 2000, planTimeoutMs: 10_000, logToConsole: false, speech: loadConfig().speech, graphics: loadConfig().graphics, assets: loadConfig().assets }, log, {
  secrets: new MemorySecretStore(),
  engines: (apiKey) => [new ClaudeApiEngine({ apiKey, log }), new ClaudeCodeEngine({ dataDir, log })],
});
const base = `http://127.0.0.1:${bridge.port}`;
const pair = async (role: "ui" | "executor") => {
  const res = await fetch(`${base}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: bridge.key, role, name: `live-${role}` }) });
  return ((await res.json()) as { token: string }).token;
};

const premiere = new SimulatedPremiere({ media: mediaFromEnv(process.env.VIBE_SIM_MEDIA) });
const executorClient: BridgeClient = new BridgeClient({ url: `ws://127.0.0.1:${bridge.port}/ws`, token: await pair("executor"), onMessage: (m) => void session.onMessage(m), onAuthenticated: () => session.onConnected() });
const session = new ExecutorSession({ adapter: premiere, send: (m) => executorClient.send(m) });
executorClient.start();

const token = await pair("ui");
const socket = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`);
const messages: ServerMessage[] = [];
socket.on("message", (data) => {
  const message = parseServerMessage(data.toString());
  if (message) messages.push(message);
});
await new Promise<void>((resolve) => socket.once("open", () => resolve()));
const send = (message: unknown) => socket.send(JSON.stringify(message));
const until = async (test: () => boolean, ms: number) => {
  const deadline = Date.now() + ms;
  while (!test()) {
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
};
const chat = (): ChatState => bridge.chat.state();
send(clientMessage("auth", { token }));
await until(() => messages.some((m) => m.type === "snapshot" && m.payload.snapshot?.sequence != null), 5000);

await bridge.chat.refreshEngines(); // asks Claude Code how it is signed in
await bridge.speech?.ready; // tools are offered only once speech recognition is known to work
bridge.chat.setEngine("claude-code", model);
if (process.env.VIBE_LIVE_ASK === "1") bridge.chat.setAutonomy("ask"); // "Ask me before every change"
const availability = bridge.chat.status().engines.find((e) => e.id === "claude-code")!;
if (!availability.available) {
  console.error(`Claude Code is not available: ${availability.reason}`);
  process.exit(1);
}

const attachments: string[] = [];
for (const file of files) {
  const res = await fetch(`${base}/api/attachments`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "X-Vibe-Filename": encodeURIComponent(path.basename(file)), "Content-Type": "application/octet-stream" }, body: fs.readFileSync(path.resolve(process.env.INIT_CWD ?? process.cwd(), file)) });
  const body = (await res.json()) as { attachment?: { id: string }; error?: string };
  if (!body.attachment) throw new Error(`upload failed: ${body.error}`);
  attachments.push(body.attachment.id);
}

const before = JSON.stringify(await premiere.readSnapshot());
const started = Date.now();
send(clientMessage("ui.chat.send", { text: request, attachments }));
await until(() => chat().busy, 5000);
const activities = new Set<string>();
await until(() => {
  const activity = chat().activity;
  if (activity) activities.add(activity);
  return !chat().busy;
}, 240_000);

const answer = process.env.VIBE_LIVE_ANSWER;
const question = chat().items.find((i) => i.kind === "confirm" && i.status === "waiting");
if (question?.kind === "confirm" && answer) {
  send(clientMessage("ui.chat.confirm", { planId: question.planId, revision: question.revision, approve: answer === "yes" }));
  await until(() => !chat().items.some((i) => i.kind === "confirm" && i.status === "waiting"), 10_000);
}

await new Promise((r) => setTimeout(r, 200));
const logText = fs.readFileSync(path.join(dataDir, "logs", "bridge.log"), "utf8");
const toolCalls = logText.split("\n").filter((line) => line.includes('"chat.tool"')).map((line) => { const e = JSON.parse(line) as { tool: string; ok: boolean; summary: string; images: number }; return `${e.tool}${e.ok ? "" : " (error)"}: ${e.summary}${e.images ? ` [${e.images} pictures]` : ""}`; });
console.log(
  JSON.stringify(
    {
      request,
      model,
      seconds: Math.round((Date.now() - started) / 100) / 10,
      whatThePersonSees: chat().items.map((i) => (i.kind === "user" ? { you: i.text, files: i.attachments.map((a) => `${a.name} (${a.kind})`) } : i.kind === "assistant" ? { claude: i.text } : i.kind === "edit" ? { change: i.title, status: i.status, undo: i.undo } : i.kind === "confirm" ? { question: i.title, steps: i.steps, status: i.status } : i.kind === "assets" ? { assetTiles: i.title, items: i.items.map((t) => `${t.inLibrary ? "[library] " : ""}${t.title} | ${t.by} | ${t.licence}${t.needsCredit ? " (credit)" : ""}`) } : i.kind === "graphic" ? { graphicPreview: i.title, seconds: i.durationSeconds, file: bridge.graphics?.file(i.graphicId) } : { notice: i.text })),
      workingIndicatorSaid: [...activities],
      keptInTheLogOnly: toolCalls,
      timelineChanged: JSON.stringify(await premiere.readSnapshot()) !== before,
      operationsAppliedToSimulatedPremiere: premiere.appliedCount,
      records: bridge.history.recent(5).map((r) => ({ what: r.title, kind: r.kind, status: r.status, approvedBy: r.approvedBy, checkpoint: r.checkpoint !== null, verified: r.operations.every((o) => o.verified !== false) })),
      claudeCodeSessions: logText.split("\n").filter((line) => line.includes('"engine.code.session"')).map((line) => { const e = JSON.parse(line) as { version: string; paidBy: string; foreign: number }; return { claudeCodeVersion: e.version, paidBy: e.paidBy, toolsNotFromVibe: e.foreign }; }),
    },
    null,
    2,
  ),
);
socket.close();
session.stop();
executorClient.stop();
await bridge.stop();
if (process.env.VIBE_LIVE_KEEP !== "1") fs.rmSync(dataDir, { recursive: true, force: true }); // VIBE_LIVE_KEEP=1 keeps rendered graphics for a look
process.exit(0);
