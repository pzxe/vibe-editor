// What the installed copy adds: downloads on request, "This computer", the way in for the
// person's own Claude Code, and installing the Premiere panel through Adobe's agent.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { HelperId } from "@vibe/protocol";
import { computerChecks } from "../src/diagnostics.ts";
import { CatalogSchema, createHelpers } from "../src/helpers/store.ts";
import type { Catalog, HelperOptions } from "../src/helpers/store.ts";
import { findFfmpeg } from "../src/media/ffmpeg.ts";
import { allowOutside, forbidOutside, outsideAllowed, readOutsideKey } from "../src/outside/access.ts";
import { startBridge } from "../src/server.ts";
import { PANEL_ID, installPanel, panelAdded, removePanel } from "../src/setup/panel.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-setup-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const log = { debug() {}, info() {}, warn() {}, error() {} } as unknown as HelperOptions["log"];
const folder = (name: string) => fs.mkdtempSync(path.join(tmp, `${name}-`));
const repo = (file: string) => fs.readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8");

// ---------- downloads on request ----------

const catalog = CatalogSchema.parse(JSON.parse(repo("services/helpers.json")));

test("every file that can be downloaded is named exactly, and Claude Code is not one of them", () => {
  for (const { files } of Object.values(catalog)) for (const file of files) assert.ok(file.url.startsWith("https://"), file.url);
  assert.ok(!/anthropic/i.test(repo("services/helpers.json")), "people get Claude Code from Anthropic themselves");
});

const source = folder("archive");
fs.mkdirSync(path.join(source, "package"));
fs.writeFileSync(path.join(source, "package", "sdk.mjs"), "export const query = 1;\n");
const tar = process.platform === "win32" ? path.join(process.env.SystemRoot!, "System32", "tar.exe") : "tar";
execFileSync(tar, ["-c", "-z", "-f", path.join(source, "sdk.tgz"), "-C", source, "package"]);
const archive = fs.readFileSync(path.join(source, "sdk.tgz"));
const plain = Buffer.from("a model");
const sha = (bytes: Buffer) => crypto.createHash("sha256").update(bytes).digest("hex");
const small: Catalog = {
  speech: { files: [{ name: "sdk", url: "https://example.test/sdk.tgz", bytes: archive.length, sha256: sha(archive), unpack: "python", strip: 1 }, { name: "model", url: "https://example.test/model", bytes: plain.length, sha256: sha(plain), file: "model/model.bin" }] },
};
const serve = (model: Buffer = plain) => (async (url: string | URL | Request) => new Response(new Uint8Array(String(url).endsWith("sdk.tgz") ? archive : model))) as typeof fetch;
const make = (options: Partial<HelperOptions> = {}) => {
  const dataDir = options.dataDir ?? folder("data");
  return { dataDir, helpers: createHelpers({ dataDir, catalog: small, log, onChange() {}, fetch: serve(), ...options }) };
};
const stateOf = (helpers: ReturnType<typeof createHelpers>, id: HelperId) => helpers.list().find((item) => item.id === id)!;

test("a download is unpacked into place, remembered, and can be taken away again", async () => {
  const { dataDir, helpers } = make();
  assert.equal(helpers.dir("speech"), null);
  await helpers.install("speech");
  const dir = helpers.dir("speech")!;
  assert.match(fs.readFileSync(path.join(dir, "python", "sdk.mjs"), "utf8"), /query/);
  assert.equal(fs.readFileSync(path.join(dir, "model", "model.bin"), "utf8"), "a model");
  assert.equal(make({ dataDir }).helpers.dir("speech"), dir, "still there after a restart");
  await helpers.remove("speech");
  assert.equal(helpers.dir("speech"), null);
  assert.ok(!fs.existsSync(dir));
});

test("a file that is not the expected one is thrown away, whether longer, shorter or changed", async () => {
  for (const wrong of ["a model and more", "a mod", "b model"]) {
    const { dataDir, helpers } = make({ fetch: serve(Buffer.from(wrong)) });
    await helpers.install("speech");
    assert.equal(helpers.dir("speech"), null);
    assert.match(stateOf(helpers, "speech").error!, /not the expected one/);
    assert.deepEqual(fs.readdirSync(path.join(dataDir, "helpers")), []);
  }
});

test("no connection is said in words, and trying again can succeed", async () => {
  let down = true;
  const { helpers } = make({ fetch: ((url: string) => (down ? Promise.reject(new Error("offline")) : serve()(url))) as typeof fetch });
  await helpers.install("speech").catch(() => {});
  assert.match(stateOf(helpers, "speech").error!, /Check the internet connection/);
  down = false;
  await helpers.install("speech");
  assert.ok(helpers.dir("speech"));
});

test("a download can be cancelled, only one runs at a time, and nothing is left behind", async () => {
  const hang = (async (_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch;
  const { dataDir, helpers } = make({ fetch: hang });
  const running = helpers.install("speech");
  assert.equal(stateOf(helpers, "speech").state, "downloading");
  await assert.rejects(helpers.install("speech"), /Another download/);
  await new Promise((resolve) => setTimeout(resolve, 50));
  helpers.cancel("speech");
  await running;
  assert.deepEqual({ ...stateOf(helpers, "speech"), bytes: 0 }, { id: "speech", state: "absent", bytes: 0, done: 0, error: null });
  assert.deepEqual(fs.readdirSync(path.join(dataDir, "helpers")), []);
});

test("something that does not run here is not kept, and says so", async () => {
  const { helpers } = make({ changed: async () => false });
  await helpers.install("speech");
  assert.equal(helpers.dir("speech"), null);
  assert.match(stateOf(helpers, "speech").error!, /does not run on this computer/);
});

test("what a cut-short download left is cleared at the next start", () => {
  const dataDir = folder("data");
  fs.mkdirSync(path.join(dataDir, "helpers", "speech-partial"), { recursive: true });
  make({ dataDir });
  assert.deepEqual(fs.readdirSync(path.join(dataDir, "helpers")), []);
});

// ---------- this computer ----------

test("what is missing comes with what to do about it, and no paths", () => {
  const nothing = computerChecks({ version: "1.2.3", executor: null, claudeCode: false, ffmpeg: false, browser: false, speech: false, gpu: null });
  assert.deepEqual(nothing.filter((check) => check.ok).map((check) => check.id), ["bridge"]);
  for (const id of ["premiere", "claude-code", "ffmpeg", "browser"]) assert.ok(nothing.find((check) => check.id === id)!.hint, id);
  const all = computerChecks({ version: "1.2.3", executor: { host: { app: "Premiere Pro (simulated)", version: "26.3" }, capabilities: { simulated: true, features: {} }, connectedAt: "" }, claudeCode: true, ffmpeg: true, browser: true, speech: true, gpu: "A card" });
  assert.ok(all.every((check) => check.ok && check.hint === null));
  assert.ok(!/[A-Z]:\\/.test(JSON.stringify([nothing, all])));
});

test("the FFmpeg that came with Vibe Editor is used before one on PATH, and a chosen one before both", () => {
  const exe = process.platform === "win32" ? ".exe" : "";
  const place = (dir: string) => {
    fs.mkdirSync(dir, { recursive: true });
    for (const name of ["ffmpeg", "ffprobe"]) fs.writeFileSync(path.join(dir, name + exe), "");
    return dir;
  };
  const [app, onPath, chosen] = [folder("app"), place(folder("path")), place(folder("chosen"))];
  assert.equal(path.dirname(findFfmpeg({ VIBE_RESOURCES: app, PATH: onPath })!.ffmpeg), onPath);
  place(path.join(app, "ffmpeg"));
  assert.equal(path.dirname(findFfmpeg({ VIBE_RESOURCES: app, PATH: onPath })!.ffmpeg), path.join(app, "ffmpeg"));
  assert.equal(path.dirname(findFfmpeg({ VIBE_RESOURCES: app, PATH: onPath, VIBE_FFMPEG_PATH: chosen })!.ffmpeg), chosen);
});

// ---------- the person's own Claude Code ----------

const quiet = async (dataDir: string) =>
  startBridge({ host: "127.0.0.1", port: 0, dataDir, uiDir: tmp, allowedOrigins: [], authTimeoutMs: 1000, commandTimeoutMs: 1000, planTimeoutMs: 1000, logToConsole: false }, log, { engines: () => [{ id: "claude-api", label: "x", detail: "x", models: [{ id: "m", label: "m" }], defaultModel: "m", availability: () => ({ available: false, reason: null }), run: async () => ({ kind: "done" }), reset() {} }], media: null, graphics: null, assets: null, speech: null, secrets: { persistent: false, get: () => null, set() {}, delete() {} } as never });

test("the outside door is closed until it is opened, and closes again", async () => {
  const dataDir = folder("outside");
  const bridge = await quiet(dataDir);
  const url = `http://127.0.0.1:${bridge.port}/api/outside/tools`;
  const status = async (key: string | null) => (await fetch(url, { headers: key === null ? {} : { authorization: `Bearer ${key}` } })).status;
  try {
    assert.equal(await status(null), 401);
    assert.equal(await status("null"), 401);
    allowOutside(dataDir);
    const key = readOutsideKey(dataDir)!;
    assert.ok(key.length >= 43);
    assert.equal(await status(key), 200);
    assert.equal(await status(`${key}x`), 401);
    assert.equal(await status(bridge.tokens.issue("ui", "panel")), 401, "the panel's token is for the panel");
    const page = await fetch(url, { headers: { authorization: `Bearer ${key}`, origin: "https://example.test" } });
    assert.equal(page.status, 403, "never from a web page, even with the key");
    const listed = (await (await fetch(url, { headers: { authorization: `Bearer ${key}` } })).json()) as { tools: Array<{ name: string }> };
    assert.ok(listed.tools.some((tool) => tool.name === "sequence_read"));
    assert.ok(!listed.tools.some((tool) => /^clip_(remove|move|trim)$/.test(tool.name)), "only the tools the chat's Claude has");
    forbidOutside(dataDir);
    assert.equal(await status(key), 401);
    assert.equal(outsideAllowed(dataDir, undefined), false);
  } finally {
    await bridge.stop();
  }
});

test("Claude Code can list and call the tools through the small program, and hears when Vibe Editor is closed", async () => {
  const dataDir = folder("mcp");
  allowOutside(dataDir);
  const bridge = await quiet(dataDir);
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(import.meta.dirname, "..", "src", "mcp.ts")], env: { ...(process.env as Record<string, string>), VIBE_DATA_DIR: dataDir, VIBE_PORT: String(bridge.port) }, stderr: "ignore" });
  const client = new Client({ name: "test", version: "1" });
  let open = true;
  const close = async () => {
    if (open) await bridge.stop();
    open = false;
  };
  const text = (result: unknown) => (result as { content: Array<{ text: string }> }).content[0]!.text;
  try {
    await client.connect(transport);
    assert.match(client.getInstructions() ?? "", /WAITING FOR THE PERSON/);
    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === "sequence_read" && tool.inputSchema.type === "object"));
    assert.match(text(await client.callTool({ name: "vibe_editor_status", arguments: {} })), /is running/);
    assert.match(text(await client.callTool({ name: "sequence_read", arguments: {} })), /not connected/i);
    const unknown = await client.callTool({ name: "clip_remove", arguments: {} });
    assert.equal(unknown.isError, true);
    await close();
    const closed = await client.callTool({ name: "sequence_read", arguments: {} });
    assert.equal(closed.isError, true);
    assert.match(text(closed), /not running/);
    assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name), ["vibe_editor_status"]);
  } finally {
    await client.close();
    await close();
  }
});

// ---------- the Premiere panel ----------

test("the panel is added to and taken from the account's own panel folder, and nothing else there is touched", () => {
  const panels = path.join(tmp, "roaming", "Adobe", "CEP", "extensions"); // never the real one
  const source = path.join(tmp, "panel", PANEL_ID);
  const target = path.join(panels, PANEL_ID);
  const write = (file: string, text: string) => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, text));
  assert.equal(installPanel(source, "en", panels).ok, false, "there is no panel");
  write(path.join(source, "CSXS", "manifest.xml"), `<ExtensionManifest ExtensionBundleId="${PANEL_ID}">`);
  write(path.join(source, "index.html"), "new");
  assert.match(installPanel(source, "en", panels).message, /not signed/);
  assert.equal(fs.existsSync(panels), false, "nothing was written");
  write(path.join(source, "META-INF", "signatures.xml"), "<signature/>");

  write(path.join(panels, "com.other.panel", "keep.txt"), "theirs");
  write(path.join(target, "theirs.txt"), "theirs");
  assert.match(installPanel(source, "en", panels).message, /something else/);
  assert.equal(removePanel(panels).ok, true);
  assert.ok(fs.existsSync(path.join(target, "theirs.txt")), "a folder that is not ours stays");
  fs.rmSync(target, { recursive: true });

  const added = installPanel(source, "both", panels);
  assert.equal(added.ok, true);
  assert.match(added.message, /Window > Extensions > Vibe Editor[\s\S]*أُضيفت/);
  assert.equal(panelAdded(panels), true);
  write(path.join(target, "left-over.js"), "old");
  assert.equal(installPanel(source, "en", panels).ok, true);
  assert.ok(!fs.existsSync(path.join(target, "left-over.js")), "an update leaves no old file, which would break the signature");
  assert.equal(removePanel(panels).ok, true);
  assert.equal(panelAdded(panels), false);
  assert.deepEqual(fs.readdirSync(panels), ["com.other.panel"]);
  assert.match(removePanel(panels).message, /was not installed/);
});
