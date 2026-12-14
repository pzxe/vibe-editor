// Plugins for Premiere: downloading, checking, putting in place and taking away. Everything
// happens in temporary folders that stand in for Premiere's own; no Premiere is involved.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { ExtrasSchema, createExtras } from "../src/extras/store.ts";
import type { Extra, ExtrasOptions } from "../src/extras/store.ts";
import { IN_USE, NOT_ALLOWED, PLACED, place, placeFromFile } from "../src/extras/place.ts";
import { writeZip } from "../src/files/zip.ts";
import "../src/engines/tools.ts"; // first: the two need each other
import { MORE } from "../src/engines/more-tools.ts";
import type { EngineToolDeps } from "../src/engines/tools.ts";
import { createLogger } from "../src/logger.ts";

const hash = (data: Buffer | string) => crypto.createHash("sha256").update(data).digest("hex");
const file = (name: string, text = name) => ({ name, data: Buffer.from(text) });
const PANEL = writeZip([file("CSXS/manifest.xml"), file("META-INF/signatures.xml"), file("index.html")]);

const item = (kind: Extra["kind"], data: Buffer, rest: Partial<Extra> = {}, name = "thing.zip"): Extra => ({
  ...{ id: `a-${kind}`, name: `A ${kind}`, publisher: "Somebody", licence: "MIT", version: "1", kind, group: "editing", about: "Does a thing", page: "https://example.com/about" },
  ...{ url: `https://example.com/${name}`, bytes: data.length, sha256: hash(data) },
  ...rest,
});

function world(t: TestContext, entries: Array<[Extra, Buffer]>, more: Partial<ExtrasOptions> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-extras-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = (name: string) => path.join(root, name);
  const folders = { effects: at("MediaCore"), sounds: at("VST3"), panels: at("panels"), templates: at("templates"), looks: at("looks"), media: at("packs"), uxp: at("uxp") };
  const opened: string[] = [];
  const states: string[] = [];
  const extras = createExtras({
    dataDir: at("data"),
    items: entries.map(([entry]) => entry),
    log: createLogger(),
    onChange: () => void states.push(extras.list().map((entry) => entry.state).join()),
    folders,
    fetch: (async (url: string) => new Response(entries.find(([entry]) => entry.url === url)![1])) as unknown as typeof fetch,
    place: async (job) => place(job, folders),
    openWith: (target) => void opened.push(target),
    programs: async () => [],
    creativeCloud: () => true,
    ...more,
  });
  const state = (id: string) => extras.list().find((entry) => entry.id === id)!;
  return { extras, folders, opened, states, state, root };
}

test("the list that ships is sound, and every download is fixed to one file", () => {
  const { items } = ExtrasSchema.parse(JSON.parse(fs.readFileSync(new URL("../../../services/extras.json", import.meta.url), "utf8")));
  assert.ok(items.length >= 50);
  for (const entry of items) {
    if (entry.kind === "link") continue;
    assert.match(entry.url!, /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//, `${entry.id}: from its maker's own release`);
  }
});

test("a signed panel goes into the panels folder, and comes out again", async (t) => {
  const { extras, folders, states, state } = world(t, [[item("panel", PANEL, { folder: "com.some.panel" }), PANEL]]);
  await extras.install("a-panel");
  assert.equal(state("a-panel").state, "installed", state("a-panel").error ?? "");
  assert.deepEqual(fs.readdirSync(path.join(folders.panels, "com.some.panel")).sort(), ["CSXS", "META-INF", "index.html"]);
  assert.deepEqual([...new Set(states)], ["waiting", "downloading", "installing", "installed"]);
  await extras.remove("a-panel");
  assert.equal(state("a-panel").state, "absent");
  assert.deepEqual(fs.readdirSync(folders.panels), []);
});

test("a panel without a signature is refused", async (t) => {
  const bad = writeZip([file("CSXS/manifest.xml")]);
  const { extras, folders, state } = world(t, [[item("panel", bad, { folder: "com.some.panel" }), bad]]);
  await extras.install("a-panel");
  assert.match(state("a-panel").error!, /not signed/);
  assert.ok(!fs.existsSync(folders.panels));
});

test("a file that is not the one expected is thrown away", async (t) => {
  const swapped = Buffer.from(PANEL);
  swapped[40]! ^= 1;
  const { extras, folders, state, root } = world(t, [[item("panel", PANEL, { folder: "com.some.panel" }), swapped]]);
  await extras.install("a-panel");
  assert.equal(state("a-panel").state, "absent");
  assert.match(state("a-panel").error!, /not the expected one/);
  assert.ok(!fs.existsSync(folders.panels));
  assert.deepEqual(fs.readdirSync(path.join(root, "data", "extras")), []);
});

test("effects and sounds: only the named parts are placed, and removal takes exactly those", async (t) => {
  const zip = writeZip([file("win/Glow.aex"), file("mac/Glow.plugin"), file("win/Extra/a.dll")]);
  const { extras, folders, state } = world(t, [[item("effect", zip, { parts: [{ from: "win/Glow.aex", to: "Glow.aex" }, { from: "win/Extra", to: "Extra" }] }), zip]]);
  fs.mkdirSync(folders.effects, { recursive: true });
  fs.writeFileSync(path.join(folders.effects, "Other.aex"), "someone else's");
  await extras.install("a-effect");
  assert.equal(state("a-effect").state, "installed", state("a-effect").error ?? "");
  assert.deepEqual(fs.readdirSync(folders.effects, { recursive: true }).sort(), ["Extra", path.join("Extra", "a.dll"), "Glow.aex", "Other.aex"]);
  await extras.remove("a-effect");
  assert.deepEqual(fs.readdirSync(folders.effects), ["Other.aex"]);
});

test("saying no to Windows, and Premiere holding the files, are told apart", async (t) => {
  const bare = Buffer.from("an effect");
  const entry = item("effect", bare, { parts: [{ from: "", to: "Glow.aex" }] }, "Glow.aex");
  for (const [code, said] of [[null, /permission/], [IN_USE, /Close it/]] as const) {
    const { extras, state } = world(t, [[entry, bare]], { place: async () => code });
    await extras.install("a-effect");
    assert.match(state("a-effect").error!, said);
    assert.equal(state("a-effect").state, "absent");
  }
});

test("a pack's files can be used by Claude, and only those", async (t) => {
  const zip = writeZip([file("Pack/README.txt"), file("Pack/Clips/leak.mp4"), file("Pack/hit.wav")]);
  const { extras, folders } = world(t, [[item("media", zip, { folder: "Light leaks" }), zip]]);
  assert.deepEqual(extras.files("a-media"), []);
  await extras.install("a-media");
  assert.deepEqual(extras.files("a-media").map((entry) => entry.ref), ["ext:a-media/Clips/leak.mp4", "ext:a-media/hit.wav"]);
  assert.equal(extras.file("ext:a-media/hit.wav"), path.join(folders.media, "Light leaks", "hit.wav"));
  for (const ref of ["ext:a-media/README.txt", "ext:a-media/../../data/key.txt", "ext:nothing/hit.wav"]) assert.equal(extras.file(ref), null, ref);
});

test("an installer is opened with Windows' internet mark on it, and not called installed", async (t) => {
  const exe = Buffer.from("MZ");
  const { extras, opened, state } = world(t, [[item("installer", exe, { program: "Some App" }, "setup.exe"), exe]]);
  await extras.install("a-installer");
  assert.equal(opened.length, 1);
  if (process.platform === "win32") assert.match(fs.readFileSync(`${opened[0]}:Zone.Identifier`, "utf8"), /ZoneId=3/);
  assert.equal(state("a-installer").state, "absent");
});

test("without Creative Cloud its plugins say so and are not downloaded", async (t) => {
  const { extras, state } = world(t, [[item("uxp", PANEL, { folder: "com.x" }, "x.ccx"), PANEL]], { creativeCloud: () => false });
  assert.equal(state("a-uxp").state, "unavailable");
  await assert.rejects(extras.install("a-uxp"), /Creative Cloud/);
});

test("several wait for one another, and a waiting one can be cancelled", async (t) => {
  const second = item("media", PANEL, { id: "second", folder: "Second" }, "second.zip");
  const { extras, state } = world(t, [[item("panel", PANEL, { folder: "com.some.panel" }), PANEL], [second, PANEL]]);
  const first = extras.install("a-panel");
  const next = extras.install("second");
  assert.equal(state("second").state, "waiting");
  extras.cancel("second");
  await Promise.all([first, next]);
  assert.deepEqual([state("a-panel").state, state("second").state], ["installed", "absent"]);
});

test("the administrator's part writes nowhere else, and believes only its own job", (t) => {
  const { folders, root } = world(t, []);
  const from = path.join(root, "from.aex");
  fs.writeFileSync(from, "new");
  const copy = (to: string, sha256 = hash("new")) => ({ remove: [], copy: [{ from, to, sha256 }] });
  for (const to of [path.join(root, "elsewhere.aex"), folders.effects, `${folders.effects}\\..\\elsewhere.aex`, `${folders.effects}x\\a.aex`]) assert.equal(place(copy(to), folders), NOT_ALLOWED, to);
  assert.equal(place({ remove: [root], copy: [] }, folders), NOT_ALLOWED);

  // a file that changed on the way: what was there before is put back
  const target = path.join(folders.effects, "Glow.aex");
  fs.mkdirSync(folders.effects);
  fs.writeFileSync(target, "old");
  assert.notEqual(place({ ...copy(target, hash("something else")), remove: [target] }, folders), PLACED);
  assert.equal(fs.readFileSync(target, "utf8"), "old");
  assert.deepEqual(fs.readdirSync(folders.effects), ["Glow.aex"]);

  const job = path.join(root, "job.json");
  const text = JSON.stringify({ ...copy(target), remove: [target] });
  fs.writeFileSync(job, text);
  assert.equal(placeFromFile(job, hash("another job"), folders), NOT_ALLOWED);
  assert.equal(placeFromFile(job, hash(text), folders), PLACED);
  assert.equal(fs.readFileSync(target, "utf8"), "new");
});

test("Claude sees what is installed, how to use it, and the files of a pack", async (t) => {
  const zip = writeZip([file("Pack/hit.wav")]);
  const { extras } = world(t, [[item("media", zip, { folder: "Hits" }), zip], [item("panel", PANEL, { folder: "com.some.panel" }), PANEL]]);
  await extras.install("a-media");
  const tool = MORE["extras.list"]!({ extras } as unknown as EngineToolDeps);
  const seen = JSON.parse((await tool.run({})).text) as { installed: Array<{ name: string; use: string }>; canBeInstalled: Array<{ name: string }> };
  assert.deepEqual(seen.installed.map((entry) => entry.name), ["A media"]);
  assert.match(seen.installed[0]!.use, /asset_add/);
  assert.deepEqual(seen.canBeInstalled.map((entry) => entry.name), ["A panel"]);
  assert.deepEqual((JSON.parse((await tool.run({ files: "a-media" })).text) as { files: string[] }).files, ["ext:a-media/hit.wav"]);
});
