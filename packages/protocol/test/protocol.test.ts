import assert from "node:assert/strict";
import { test } from "node:test";
import { clientMessage, parseClientMessage, parseServerMessage, serverMessage, ConnectRequestSchema } from "../src/index.ts";

test("round-trips a valid client message", () => {
  const msg = clientMessage("executor.hello", {
    host: { app: "premierepro", version: "26.5.1" },
    capabilities: { simulated: false, features: { razor: false } },
  });
  assert.deepEqual(parseClientMessage(JSON.stringify(msg)), msg);
});

test("rejects unknown message types, wrong versions and garbage", () => {
  assert.equal(parseClientMessage(JSON.stringify({ v: 1, id: "a", type: "clip.delete", payload: {} })), null);
  assert.equal(parseClientMessage(JSON.stringify({ v: 2, id: "a", type: "ping" })), null);
  assert.equal(parseClientMessage("not json"), null);
  assert.equal(parseClientMessage(JSON.stringify({ v: 1, id: "a", type: "auth", payload: { token: "short" } })), null);
});

test("a server-only message is not accepted as a client message", () => {
  const state = serverMessage("auth.ok", { role: "ui", clientId: "c1" });
  assert.equal(parseClientMessage(JSON.stringify(state)), null);
  assert.deepEqual(parseServerMessage(JSON.stringify(state)), state);
});

test("a request to connect needs a key and a known role", () => {
  assert.equal(ConnectRequestSchema.safeParse({ key: "k".repeat(43), role: "ui", name: "panel" }).success, true);
  assert.equal(ConnectRequestSchema.safeParse({ key: "123456", role: "ui", name: "panel" }).success, false);
  assert.equal(ConnectRequestSchema.safeParse({ key: "k".repeat(43), role: "admin", name: "panel" }).success, false);
});
