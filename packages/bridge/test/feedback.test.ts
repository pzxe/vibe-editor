import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Feedback, logForReport, withoutPersonal } from "../src/feedback/github.ts";
import { createLogger } from "../src/logger.ts";
import { MemorySecretStore } from "../src/secrets/store.ts";
import { startBridge } from "../src/server.ts";

const log = createLogger({ console: false });
const repository = { owner: "someone", name: "vibe-editor", appClientId: "Iv1.abcdef", inChatClaudeCode: true };

/** A stand-in for GitHub. Proves what is sent, not that GitHub takes it. */
function github(answers: Array<[number, object]>) {
  const asked: Array<{ url: string; body: any; headers: Record<string, string> }> = [];
  const fake = (async (url: string, init: RequestInit) => {
    asked.push({ url, body: JSON.parse(String(init.body)), headers: init.headers as Record<string, string> });
    const [status, body] = answers.shift() ?? [500, {}];
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { asked, fake };
}

test("paths, names, addresses and keys are taken out; what helps is kept", () => {
  const env = { USERNAME: "Maryam", COMPUTERNAME: "MARYAM-PC" };
  const said = withoutPersonal(
    [
      String.raw`{"event":"media.failed","file":"D:\\Client Films\\O'Brien wedding\\take 1.mp4","code":3}`,
      "at C:/Users/Maryam/AppData/Local/app.mjs:10:2",
      "maryam wrote to maryam@example.com from MARYAM-PC",
      "token ghp_abcdefghijklmnop1234 key sk-ant-REDACTED",
      "http://127.0.0.1:47600/health answered 200",
    ].join("\n"),
    env,
  );
  for (const gone of ["Client", "Brien", "wedding", "take 1", "aryam", "ARYAM", "example.com", "ghp_", "sk-ant"]) assert.ok(!said.includes(gone), `${gone} is still in: ${said}`);
  for (const kept of ["media.failed", "[path.mp4]", '"code":3', "http://127.0.0.1:47600/health answered 200"]) assert.ok(said.includes(kept), `${kept} is missing: ${said}`);
});

test("the log for a report is the newest part, from the start of a line", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-feedback-"));
  fs.mkdirSync(path.join(dir, "logs"));
  fs.writeFileSync(path.join(dir, "logs", "bridge.log"), Array.from({ length: 30_000 }, (_, i) => `line ${i}`).join("\n"));
  const text = logForReport(dir);
  assert.ok(text.length <= 200_000 && text.endsWith("line 29999") && /^line \d+\n/.test(text));
  assert.equal(logForReport(path.join(dir, "nowhere")), "");
  fs.rmSync(dir, { recursive: true });
});

test("signing in shows a code, waits for the person, and keeps the token out of sight", async () => {
  const { asked, fake } = github([
    [200, { device_code: "dev", user_code: "ABCD-1234", interval: 5, expires_in: 900 }],
    [200, { error: "authorization_pending" }],
    [200, { access_token: "ghu_secret" }],
  ]);
  const opened: string[] = [];
  const secrets = new MemorySecretStore();
  let go: (() => void) | undefined;
  const feedback = new Feedback({ repository, secrets, log, open: (url) => void opened.push(url), version: "1", fetch: fake, wait: () => new Promise((resolve) => (go = resolve)) });
  await feedback.signIn();
  assert.deepEqual(opened, ["https://github.com/login/device"]);
  assert.equal(feedback.state().code, "ABCD-1234");
  for (let i = 0; i < 2; i++) {
    go!();
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.deepEqual(feedback.state(), { way: "app", signedIn: true, code: null, error: null });
  assert.ok(asked.every(({ body }) => !("client_secret" in body)));
  feedback.signOut();
  assert.equal(secrets.get("github-token"), null);
});

test("a long log goes into comments, whole and cleaned; nothing is sent twice", async () => {
  const { asked, fake } = github([[201, { number: 7 }], [201, {}], [201, {}], [201, {}]]);
  const secrets = new MemorySecretStore();
  secrets.set("github-token", JSON.stringify({ access: "ghu_secret", refresh: null }));
  const feedback = new Feedback({ repository, secrets, log, open: () => assert.fail("no browser needed"), version: "1", fetch: fake });
  const long = `\`\`\`\n${"x".repeat(130_000)}\nC:\\private\\a.mov`;
  assert.deepEqual(await feedback.send({ kind: "problem", title: "It stopped", text: "After the cut", log: long }, "Vibe Editor 1"), { sent: true, url: "https://github.com/someone/vibe-editor/issues/7" });
  assert.equal(asked[0]!.url, "https://api.github.com/repos/someone/vibe-editor/issues");
  assert.equal(asked[0]!.body.title, "[Problem] It stopped");
  assert.equal(asked.length, 4);
  const all = asked.map(({ body }) => body.body as string);
  assert.ok(all.every((body) => body.length < 65_536));
  assert.equal(all.join("").split("x").length - 1 >= 130_000, true);
  assert.ok(!all.join("").includes("private"));
  assert.ok(all[1]!.includes("````text"), "a fence the log cannot close");

  const silent = new Feedback({ repository, secrets, log, open: () => {}, version: "1", fetch: (async () => Promise.reject(new Error("gone"))) as unknown as typeof fetch });
  await assert.rejects(silent.send({ kind: "suggestion", title: "Idea", text: "", log: null }, ""), /Look at the repository before sending again/);
});

test("an ended sign-in is forgotten and said", async () => {
  const secrets = new MemorySecretStore();
  secrets.set("github-token", JSON.stringify({ access: "old", refresh: null }));
  const feedback = new Feedback({ repository, secrets, log, open: () => {}, version: "1", fetch: github([[401, {}]]).fake });
  await assert.rejects(feedback.send({ kind: "suggestion", title: "Idea", text: "", log: null }, ""), /sign-in has ended/);
  assert.equal(feedback.state().signedIn, false);
});

test("without the project's GitHub App, GitHub's own form opens, filled in", async () => {
  const opened: string[] = [];
  const feedback = new Feedback({ repository: { ...repository, appClientId: null }, secrets: new MemorySecretStore(), log, open: (url) => void opened.push(url), version: "1", fetch: (async () => assert.fail("nothing is sent")) as unknown as typeof fetch });
  assert.deepEqual(await feedback.send({ kind: "problem", title: "عطل", text: "توقف بعد القص", log: "y".repeat(50_000) }, "Vibe Editor 1"), { sent: false, url: null });
  const url = new URL(opened[0]!);
  assert.equal(url.origin + url.pathname, "https://github.com/someone/vibe-editor/issues/new");
  assert.ok(url.searchParams.get("body")!.includes("توقف بعد القص") && opened[0]!.length < 8000);
});

test("over the local connection: the panel's key, the pages, and only for the paired interface", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-feedback-"));
  const keyFile = path.join(dir, "account", "panel-key.txt");
  const repositoryFile = path.join(dir, "repository.json");
  fs.writeFileSync(repositoryFile, JSON.stringify({ owner: "someone", name: null, appClientId: null }));
  const opened: string[] = [];
  const bridge = await startBridge({ host: "127.0.0.1", port: 0, dataDir: dir, uiDir: dir, allowedOrigins: [], authTimeoutMs: 300, commandTimeoutMs: 300, planTimeoutMs: 300, logToConsole: false, panelKeyFile: keyFile, repositoryFile }, log, { openUrl: (url) => void opened.push(url), secrets: new MemorySecretStore() });
  const post = (where: string, body: object, headers: Record<string, string> = {}) => fetch(`http://127.0.0.1:${bridge.port}${where}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  try {
    const key = fs.readFileSync(keyFile, "utf8");
    assert.ok(key.length >= 40);
    assert.equal((await post("/connect", { role: "executor", name: "panel", withUi: true, key: `${key.slice(1)}a` })).status, 401);
    assert.equal((await post("/connect", {})).status, 400);
    assert.notEqual((await post("/connect", { role: "executor", name: "panel", withUi: true, key }, { origin: "https://example.com" })).status, 200, "never for a website");
    const { token, uiToken } = (await (await post("/connect", { role: "executor", name: "panel", withUi: true, key })).json()) as { token: string; uiToken: string };
    const ui = { Authorization: `Bearer ${uiToken}` };
    assert.equal((await fetch(`http://127.0.0.1:${bridge.port}/api/about`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${bridge.port}/api/feedback/log`, { headers: { Authorization: `Bearer ${token}` } })).status, 401);
    const about = (await (await fetch(`http://127.0.0.1:${bridge.port}/api/about`, { headers: ui })).json()) as { github: { way: string } };
    assert.equal(about.github.way, "none");
    assert.equal((await post("/api/open", { page: "profile" }, ui)).status, 200);
    for (const page of ["repository", "https://example.com", "constructor"]) assert.equal((await post("/api/open", { page }, ui)).status, 404, page);
    assert.deepEqual(opened, ["https://github.com/someone"]);
    assert.equal((await post("/api/feedback/send", { kind: "problem", title: "It stopped", text: "", log: null }, ui)).status, 502);
  } finally {
    await bridge.stop();
  }
  assert.ok(!fs.existsSync(keyFile));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a token that ran out is renewed by itself, without a secret, and the issue is posted once", async () => {
  const { asked, fake } = github([[401, {}], [200, { access_token: "new", refresh_token: "next" }], [201, { number: 3 }]]);
  const secrets = new MemorySecretStore();
  secrets.set("github-token", JSON.stringify({ access: "old", refresh: "first" }));
  const feedback = new Feedback({ repository, secrets, log, open: () => {}, version: "1", fetch: fake });
  assert.equal((await feedback.send({ kind: "suggestion", title: "Idea", text: "", log: null }, "")).sent, true);
  assert.deepEqual(asked[1]!.body, { client_id: "Iv1.abcdef", grant_type: "refresh_token", refresh_token: "first" });
  assert.equal(asked[2]!.headers.Authorization, "Bearer new");
  assert.deepEqual(JSON.parse(secrets.get("github-token")!), { access: "new", refresh: "next" });
});
