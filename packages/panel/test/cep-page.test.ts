// The CEP panel as Premiere would open it: the built page, from disk, in a real browser, with the
// stand-in for ExtendScript behind the one function CEP gives it. The program is the real bridge
// with the real interface. Shows that the page from disk can show the program's page, that it
// connects by itself, and that Premiere's timeline arrives. It says nothing about Premiere.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startBridge } from "@vibe/bridge";
import { createLogger } from "@vibe/bridge/logger";
import { findBrowser } from "@vibe/renderer";
import WebSocket from "ws";
import { buildCep } from "../build-cep.mjs";

const uiDir = fileURLToPath(new URL("../../ui/dist", import.meta.url));
const browser = findBrowser();
const skip = !browser ? "no Chrome or Edge" : !fs.existsSync(path.join(uiDir, "premiere.html")) ? "the interface is not built (pnpm build:ui)" : false;

for (const byKey of [false, true]) test(byKey ? "installed: the panel starts the program by itself and needs no code" : "without the program's key the panel explains itself and never asks for a code", { skip, timeout: 60_000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-cep-"));
  const keyFile = path.join(tmp, "account", "VibeEditor", "panel-key.txt");
  const run = (port: number) => startBridge({ host: "127.0.0.1", port, ...(byKey ? { panelKeyFile: keyFile } : {}), dataDir: path.join(tmp, "data"), uiDir, allowedOrigins: [], authTimeoutMs: 2000, commandTimeoutMs: 5000, planTimeoutMs: 5000, logToConsole: false }, createLogger({ console: false }));
  let bridge = await run(0);
  const panel = await buildCep(path.join(tmp, "com.vibeeditor.cep"), bridge.port);
  const read = (name: string) => fs.readFileSync(new URL(name, import.meta.url), "utf8");
  fs.writeFileSync(
    path.join(panel, "stand-in.js"),
    `${read("./fake-extendscript.js")}\nfake.open();\n${read("../cep/host.jsx")}\nwindow.__adobe_cep__ = { getHostEnvironment: () => '{"appVersion":"26.5.1"}', evalScript: (code, done) => setTimeout(() => done(String((0, eval)(code)))), getSystemPath: () => "file:///C:/Users/An%20Account/AppData/Roaming" };
window.started = []; window.files = { "program.json": JSON.stringify({ program: "C:\\\\Programs\\\\Vibe Editor.exe" }) };
window.cep = ${byKey} ? { fs: { readFile: (file) => { const found = files[file.replace("C:/Users/An Account/AppData/Roaming/VibeEditor/", "")]; return found ? { err: 0, data: found } : { err: 3, data: "" }; } }, process: { createProcess: (...args) => (started.push(args), { err: 0, data: 1 }) } } : undefined;`,
  );
  // As in Premiere: when the panel opens, the program is not running yet.
  const port = bridge.port;
  if (byKey) {
    await bridge.stop();
    assert.ok(!fs.existsSync(keyFile), "the key does not outlive the program");
  }
  const page = path.join(panel, "index.html");
  fs.writeFileSync(page, fs.readFileSync(page, "utf8").replace('<script src="relay.js">', '<script src="stand-in.js"></script><script src="relay.js">'));

  const chrome = spawn(browser!, ["--headless=new", "--no-first-run", "--remote-debugging-port=0", "--window-size=420,700", `--user-data-dir=${path.join(tmp, "profile")}`, pathToFileURL(page).href], { stdio: ["ignore", "ignore", "pipe"] });
  const sockets: WebSocket[] = [];
  try {
    const endpoint = await new Promise<string>((resolve, reject) => {
      let text = "";
      chrome.stderr.on("data", (data) => {
        text += String(data);
        const found = /ws:\/\/127\.0\.0\.1:\d+/.exec(text);
        if (found) resolve(found[0].replace("ws:", "http:"));
      });
      chrome.once("exit", () => reject(new Error("the browser closed")));
    });
    const until = async <T>(what: string, look: () => Promise<T | undefined | false | null>): Promise<T> => {
      for (let i = 0; i < 150; i++) {
        const got = await look().catch(() => undefined);
        if (got) return got;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error(`never happened: ${what}`);
    };
    // The browser keeps the program's page in a process of its own, so each of the two is talked to separately.
    const attach = async (type: string, start: string) => {
      const target = await until(`a ${type} at ${start}`, async () => ((await (await fetch(`${endpoint}/json`)).json()) as Array<{ type: string; url: string; webSocketDebuggerUrl: string }>).find((t) => t.type === type && t.url.startsWith(start)));
      const ws = new WebSocket(target.webSocketDebuggerUrl);
      sockets.push(ws);
      await new Promise((resolve) => ws.once("open", resolve));
      let n = 0;
      const answers = new Map<number, (result: any) => void>();
      ws.on("message", (data) => {
        const m = JSON.parse(String(data)) as { id?: number; result?: unknown };
        if (m.id) answers.get(m.id)?.(m.result);
      });
      return (method: string, params: object = {}) => new Promise<any>((resolve) => (answers.set(++n, resolve), ws.send(JSON.stringify({ id: n, method, params }))));
    };
    const panelPage = await attach("page", "file:");
    if (byKey) {
      const started = await until("the panel starts the program", async () => JSON.parse((await panelPage("Runtime.evaluate", { expression: "window.started.length ? JSON.stringify(window.started) : null" })).result?.value));
      assert.deepEqual(started, [["C:\\Programs\\Vibe Editor.exe", "--with-premiere"]]);
      bridge = await run(port);
      await panelPage("Runtime.evaluate", { expression: `files["panel-key.txt"] = ${JSON.stringify(fs.readFileSync(keyFile, "utf8"))}` });
    }
    const programPage = await attach("iframe", `http://127.0.0.1:${bridge.port}/ui/premiere.html`);
    const inProgram = async (expression: string): Promise<unknown> => (await programPage("Runtime.evaluate", { expression })).result?.value;

    if (!byKey) return void (await until("without a key it says why, and asks for nothing", () => inProgram(`/already open/.test(document.querySelector("#message h1")?.textContent ?? "") && document.querySelector("input") === null`)));
    await until("the panel is connected", () => inProgram(`/Connected · Premiere Pro 26\\.5\\.1/.test(document.getElementById("status")?.textContent ?? "")`));
    await until("the chat is shown inside it", () => inProgram(`document.querySelector("#view iframe")?.contentDocument?.querySelector("textarea") !== null && document.querySelector("#view iframe") !== null`));
    const state = await until("the timeline arrives", async () => {
      const token = await inProgram(`localStorage.getItem("vibe.panel.tokens")`);
      const state = (await (await fetch(`http://127.0.0.1:${bridge.port}/api/state`, { headers: { Authorization: `Bearer ${(JSON.parse(String(token)) as { ui: string }).ui}` } })).json()) as { executor?: { capabilities: { simulated: boolean } } };
      return state.executor ? state : null;
    });
    assert.equal(state.executor!.capabilities.simulated, false);

    const shot = process.env.VIBE_TEST_SHOT;
    if (shot) {
      await new Promise((r) => setTimeout(r, 1500));
      fs.writeFileSync(shot, Buffer.from((await panelPage("Page.captureScreenshot")).data, "base64"));
    }
  } finally {
    for (const socket of sockets) socket.close();
    const gone = new Promise((resolve) => chrome.once("exit", resolve));
    chrome.kill();
    await Promise.race([gone, new Promise((r) => setTimeout(r, 3000))]);
    await bridge.stop();
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
