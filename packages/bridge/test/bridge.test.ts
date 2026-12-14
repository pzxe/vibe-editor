import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import WebSocket from "ws";
import { clientMessage, parseServerMessage } from "@vibe/protocol";
import type { ClientMessage, ServerMessage } from "@vibe/protocol";
import { BridgeClient } from "@vibe/protocol/client";
import type { ClientStatus } from "@vibe/protocol/client";
import { startBridge } from "../src/server.ts";
import type { Bridge } from "../src/server.ts";
import type { BridgeConfig } from "../src/config.ts";
import { createLogger, redact } from "../src/logger.ts";
import { childEnv } from "@vibe/renderer";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-bridge-test-"));
const uiDir = path.join(dataDir, "ui");
fs.mkdirSync(uiDir);
fs.writeFileSync(path.join(uiDir, "index.html"), "<html>test ui</html>");
fs.writeFileSync(path.join(dataDir, "secret.txt"), "must never be served");

const quiet = createLogger({ console: false });
const config = (port = 0): BridgeConfig => ({
  host: "127.0.0.1",
  port,
  dataDir,
  uiDir,
  allowedOrigins: [],
  authTimeoutMs: 300,
  commandTimeoutMs: 300,
  planTimeoutMs: 2000,
  logToConsole: false,
});

let bridge: Bridge;
let base: string;
const shown: string[] = [];

before(async () => {
  bridge = await startBridge(config(), quiet, { showFile: (file) => void shown.push(file) });
  base = `http://127.0.0.1:${bridge.port}`;
});
after(async () => {
  await bridge.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const pair = (key: string, role: "ui" | "executor", headers: Record<string, string> = {}) =>
  fetch(`${base}/connect`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ key, role, name: `test-${role}` }) });

async function tokenFor(role: "ui" | "executor"): Promise<string> {
  const res = await pair(bridge.key, role);
  assert.equal(res.status, 200);
  return ((await res.json()) as { token: string }).token;
}

/** Raw socket helper that records every message and lets a test wait for one. */
function open(options: { origin?: string } = {}) {
  const socket = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`, options.origin ? { origin: options.origin } : {});
  const messages: ServerMessage[] = [];
  const waiters: Array<{ match: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }> = [];
  socket.on("message", (data) => {
    const message = parseServerMessage(data.toString());
    if (!message) return;
    messages.push(message);
    for (const waiter of [...waiters]) {
      if (waiter.match(message)) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(message);
      }
    }
  });
  return {
    socket,
    messages,
    opened: new Promise<void>((resolve, reject) => {
      socket.once("open", () => resolve());
      socket.once("error", reject);
    }),
    closed: new Promise<number>((resolve) => socket.once("close", (code) => resolve(code))),
    send: (message: ClientMessage) => socket.send(JSON.stringify(message)),
    next: (match: (m: ServerMessage) => boolean, ms = 2000) =>
      new Promise<ServerMessage>((resolve, reject) => {
        const found = messages.find(match);
        if (found) return resolve(found);
        const timer = setTimeout(() => reject(new Error("timed out waiting for message")), ms);
        waiters.push({ match, resolve: (m) => (clearTimeout(timer), resolve(m)) });
      }),
  };
}

async function connect(role: "ui" | "executor") {
  const token = await tokenFor(role);
  const conn = open();
  await conn.opened;
  conn.send(clientMessage("auth", { token }));
  await conn.next((m) => m.type === "auth.ok");
  return { ...conn, token };
}

const hello = () =>
  clientMessage("executor.hello", { host: { app: "premierepro-simulated", version: "26.5.1" }, capabilities: { simulated: true, features: { "clip.razor": false } } });

// ---------- HTTP ----------

test("health responds without authentication and exposes no state", async () => {
  const body = (await (await fetch(`${base}/health`)).json()) as Record<string, unknown>;
  assert.equal(body.ok, true);
  assert.equal("executor" in body, false);
});

test("requests with a foreign Host header are refused (DNS rebinding)", async () => {
  const status = await new Promise<number>((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: bridge.port, path: "/health", headers: { Host: "evil.example.com" } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end();
  });
  assert.equal(status, 403);
});

test("connecting: only with the key left in the data folder, which is gone after a stop and new after a start", async () => {
  assert.equal(fs.readFileSync(path.join(dataDir, "connect-key.txt"), "utf8"), bridge.key);
  assert.equal((await pair(`${bridge.key.slice(1)}a`, "ui")).status, 401);
  assert.equal((await pair("123456", "ui")).status, 400, "there is no code any more");
  assert.equal((await pair(bridge.key, "ui")).status, 200);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-key-"));
  const other = await startBridge({ ...config(), dataDir: folder }, createLogger({ console: false }));
  assert.notEqual(other.key, bridge.key);
  await other.stop();
  assert.equal(fs.existsSync(path.join(folder, "connect-key.txt")), false);
});

test("connecting from a web page origin is refused", async () => {
  const res = await pair(bridge.key, "ui", { Origin: "https://evil.example.com" });
  assert.equal(res.status, 403);
});

test("the state API requires a valid token", async () => {
  assert.equal((await fetch(`${base}/api/state`)).status, 401);
  assert.equal((await fetch(`${base}/api/state`, { headers: { Authorization: "Bearer not-a-real-token-000000" } })).status, 401);
  const token = await tokenFor("ui");
  assert.equal((await fetch(`${base}/api/state`, { headers: { Authorization: `Bearer ${token}` } })).status, 200);
});

test("static UI hosting cannot escape its folder", async () => {
  assert.equal((await fetch(`${base}/ui/`)).status, 200);
  for (const attempt of ["/ui/..%2Fsecret.txt", "/ui/%2e%2e/secret.txt", "/ui/..%5Csecret.txt"]) {
    const res = await fetch(`${base}${attempt}`);
    assert.notEqual(res.status, 200, attempt);
    assert.equal((await res.text()).includes("must never be served"), false, attempt);
  }
});

// ---------- WebSocket ----------

test("a WebSocket from a web page origin is refused at the handshake", async () => {
  const conn = open({ origin: "https://evil.example.com" });
  await assert.rejects(conn.opened);
});

test("a connection that never authenticates is dropped", async () => {
  const conn = open();
  await conn.opened;
  assert.equal(await conn.closed, 4401);
});

test("an invalid token is rejected", async () => {
  const conn = open();
  await conn.opened;
  conn.send(clientMessage("auth", { token: "x".repeat(40) }));
  await conn.next((m) => m.type === "auth.error");
  assert.equal(await conn.closed, 4403);
});

test("messages before authentication close the connection", async () => {
  const conn = open();
  await conn.opened;
  conn.send(hello());
  assert.equal(await conn.closed, 4401);
});

test("executor capabilities reach the UI, and disconnecting clears them", async () => {
  const ui = await connect("ui");
  const initial = await ui.next((m) => m.type === "state");
  assert.equal(initial.type === "state" && initial.payload.executor, null);

  const executor = await connect("executor");
  executor.send(hello());
  const withExecutor = await ui.next((m) => m.type === "state" && m.payload.executor !== null);
  assert.ok(withExecutor.type === "state" && withExecutor.payload.executor);
  assert.equal(withExecutor.payload.executor.capabilities.simulated, true);
  assert.equal(withExecutor.payload.executor.host.version, "26.5.1");

  const seen = ui.messages.length;
  executor.socket.close();
  await executor.closed;
  await ui.next((m) => ui.messages.indexOf(m) >= seen && m.type === "state" && m.payload.executor === null);
  ui.socket.close();
  await ui.closed;
});

test("a UI client cannot impersonate the executor", async () => {
  const ui = await connect("ui");
  ui.send(hello());
  const error = await ui.next((m) => m.type === "error");
  assert.equal(error.type === "error" && error.payload.code, "forbidden");
  assert.equal(bridge.state().executor, null);
  ui.socket.close();
  await ui.closed;
});

test("only one executor may be connected at a time", async () => {
  const first = await connect("executor");
  first.send(hello());
  const token = await tokenFor("executor");
  const second = open();
  await second.opened;
  second.send(clientMessage("auth", { token }));
  await second.next((m) => m.type === "auth.error");
  assert.equal(await second.closed, 4409);
  first.socket.close();
  await first.closed;
});

test("malformed messages after authentication get an error, not a crash", async () => {
  const ui = await connect("ui");
  ui.socket.send("{ this is not json");
  ui.socket.send(JSON.stringify({ v: 1, id: "x", type: "clip.delete", payload: { everything: true } }));
  const error = await ui.next((m) => m.type === "error");
  assert.equal(error.type === "error" && error.payload.code, "invalid_message");
  ui.send(clientMessage("ping", {}));
  await ui.next((m) => m.type === "pong");
  ui.socket.close();
  await ui.closed;
});

// ---------- persistence and reconnection ----------

test("tokens survive a bridge restart and the client reconnects by itself", async () => {
  const token = await tokenFor("ui");
  const port = bridge.port;
  const statuses: ClientStatus[] = [];
  const client = new BridgeClient({
    url: `ws://127.0.0.1:${port}/ws`,
    token,
    minRetryMs: 50,
    maxRetryMs: 100,
    onMessage: () => {},
    onStatus: (s) => statuses.push(s),
  });
  const until = async (predicate: () => boolean) => {
    for (let i = 0; i < 100 && !predicate(); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(predicate(), `statuses: ${statuses.join(",")}`);
  };
  client.start();
  await until(() => client.status === "online");

  await bridge.stop();
  await until(() => statuses.includes("offline"));
  bridge = await startBridge(config(port), quiet, { showFile: (file) => void shown.push(file) });
  const offlineAt = statuses.lastIndexOf("offline");
  await until(() => statuses.indexOf("online", offlineAt) !== -1);
  client.stop();
});

test("a client with a revoked token stops retrying and reports 'rejected'", async () => {
  let status = "offline" as ClientStatus;
  const client = new BridgeClient({ url: `ws://127.0.0.1:${bridge.port}/ws`, token: "y".repeat(43), minRetryMs: 20, onMessage: () => {}, onStatus: (s) => (status = s) });
  client.start();
  for (let i = 0; i < 60 && status !== "rejected"; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(status, "rejected");
  client.stop();
});

test("tokens are stored only as hashes", async () => {
  const token = await tokenFor("ui");
  const stored = fs.readFileSync(path.join(dataDir, "tokens.json"), "utf8");
  assert.equal(stored.includes(token), false);
});

// ---------- logging ----------

test("the logger redacts secrets by key and by value", () => {
  const out = JSON.stringify(
    redact({
      token: "abc123",
      nested: { apiKey: "sk-ant-api03-AAAAAAAAAAAAAAAA", note: "key is sk-ant-api03-BBBBBBBBBBBBBBBB ok" },
      headers: { Authorization: "Bearer zzzzzzzzzzzzzzzz" },
      message: "sent Bearer qqqqqqqqqqqqqqqq to server",
      safe: "hello",
    })
  );
  for (const leaked of ["abc123", "AAAAAAAA", "BBBBBBBB", "zzzzzzzz", "qqqqqqqq"]) assert.equal(out.includes(leaked), false, leaked);
  assert.ok(out.includes("hello"));
});

test("helper programs are started without credentials in their environment", () => {
  const env = childEnv({ PATH: "x", ANTHROPIC_API_KEY: "k", ANTHROPIC_AUTH_TOKEN: "t", HF_TOKEN: "h", MY_SECRET: "s", OPENAI_APIKEY: "o", SystemRoot: "C:\\Windows", TOKENIZERS_PARALLELISM: "1" });
  assert.deepEqual(Object.keys(env).sort(), ["PATH", "SystemRoot", "TOKENIZERS_PARALLELISM"]);
});

test("the interface may be framed by itself, by pages on this computer (the CEP panel) and by origins the person allowed, not by websites", async () => {
  const res = await fetch(`${base}/ui/index.html`);
  assert.match(res.headers.get("content-security-policy") ?? "", /frame-ancestors 'self' file:$/);
  await res.arrayBuffer();
});

test('a page without an address of its own ("null": a file, or a sandboxed page on the web) cannot connect', async () => {
  const res = await fetch(`${base}/connect`, { method: "POST", headers: { "content-type": "application/json", Origin: "null" }, body: JSON.stringify({ key: bridge.key, role: "executor", name: "x", withUi: true }) });
  assert.equal(res.status, 403);
  await res.arrayBuffer();
});

test("connecting: the Premiere panel gets a token for each of its two halves; the interface alone cannot ask for both", async () => {
  const both = await fetch(`${base}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: bridge.key, role: "executor", name: "panel", withUi: true }) });
  assert.equal(both.status, 200);
  const paired = (await both.json()) as { token: string; role: string; uiToken?: string };
  assert.equal(paired.role, "executor");
  assert.ok(paired.uiToken && paired.uiToken !== paired.token);
  const state = await fetch(`${base}/api/state`, { headers: { Authorization: `Bearer ${paired.uiToken}` } });
  assert.equal(state.status, 200);

  const uiOnly = await fetch(`${base}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: bridge.key, role: "ui", name: "browser", withUi: true }) });
  assert.equal(uiOnly.status, 200);
  assert.equal(((await uiOnly.json()) as { uiToken?: string }).uiToken, undefined);
});

test("transcripts and exported files are only for a paired interface, and only files in the exports folder can be shown", async () => {
  const ui = await tokenFor("ui");
  const executor = await tokenFor("executor");
  const ask = (path: string, token: string | null, body?: unknown) => fetch(`${base}${path}`, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }).then((res) => res.status);
  const line = { lines: [{ from: 0, to: 1, text: "x" }] };
  for (const token of [null, executor]) {
    assert.equal(await ask("/api/transcripts/tr-abcdef123", token), 401);
    assert.equal(await ask("/api/transcripts/tr-abcdef123", token, line), 401);
    assert.equal(await ask("/api/exports/show", token, { name: "a.srt" }), 401);
  }
  assert.equal(await ask("/api/transcripts/tr-abcdef123", ui), 404);
  assert.equal(await ask("/api/transcripts/tr-abcdef123", ui, line), 404);
  assert.equal(await ask("/api/transcripts/tr-abcdef123", ui, { lines: [], reset: true }), 400);
  fs.mkdirSync(path.join(dataDir, "exports"), { recursive: true });
  fs.writeFileSync(path.join(dataDir, "exports", "a.srt"), "1");
  for (const name of ["../secret.txt", "..\\secret.txt", "missing.srt", 5]) assert.equal(await ask("/api/exports/show", ui, { name }), 404);
  assert.deepEqual(shown, []);
  assert.equal(await ask("/api/exports/show", ui, { name: "a.srt" }), 200);
  assert.deepEqual(shown, [path.join(dataDir, "exports", "a.srt")]);
});
