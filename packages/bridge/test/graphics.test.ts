import { PreparedEdits } from "../src/engines/tools.ts";
// Graphics on the bridge side: what gets made and when, what Claude is told, and the rule that
// a file path on the timeline always comes from the bridge's own record, never from the model.
// The renderer is replaced by a stand-in here; the real one is tested in packages/renderer.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { Capabilities, Plan, ProjectSnapshot } from "@vibe/protocol";
import { GRAPHIC_FILE, PREVIEW_FILE, RenderError } from "@vibe/renderer";
import type { RenderJob, RenderResult } from "@vibe/renderer";
import { Readable } from "node:stream";
import type { Assets } from "../src/assets/library.ts";
import type { Media } from "../src/media/ffmpeg.ts";
import { AttachmentStore } from "../src/attachments/store.ts";
import { ContextStore } from "../src/context/store.ts";
import { ClaudeApiEngine } from "../src/engines/claude-api.ts";
import { SYSTEM_PROMPT } from "../src/engines/prompt.ts";
import { buildEngineTools, runEngineTool } from "../src/engines/tools.ts";
import { createGraphics } from "../src/graphics/store.ts";
import type { Graphic, Graphics } from "../src/graphics/store.ts";
import { HistoryStore } from "../src/history/store.ts";
import { createLogger } from "../src/logger.ts";
import { PlanManager } from "../src/plans/manager.ts";
import { startBridge } from "../src/server.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-graphics-test-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const log = createLogger({ console: false });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A renderer that writes two small files and remembers what it was asked. */
function fakeRenderer(behaviour: { delayMs?: number; fail?: Error } = {}) {
  const jobs: RenderJob[] = [];
  const render = async (job: RenderJob): Promise<RenderResult> => {
    jobs.push(job);
    job.onProgress?.(0.5);
    if (behaviour.delayMs) await sleep(behaviour.delayMs);
    if (behaviour.fail) throw behaviour.fail;
    fs.mkdirSync(job.outDir, { recursive: true });
    fs.writeFileSync(path.join(job.outDir, GRAPHIC_FILE), "video");
    fs.writeFileSync(path.join(job.outDir, PREVIEW_FILE), "preview");
    const frames = Math.round(job.durationSeconds * job.fps);
    return { file: path.join(job.outDir, GRAPHIC_FILE), preview: path.join(job.outDir, PREVIEW_FILE), frames, drawn: 3, states: [{ frame: 0, state: "a" }, { frame: 30, state: "b" }], bytes: 5 };
  };
  return { jobs, render };
}
const store = (renderer = fakeRenderer(), dataDir = fs.mkdtempSync(path.join(tmp, "data-"))) => ({ renderer, dataDir, graphics: createGraphics({ dataDir, browser: "browser", ffmpeg: "ffmpeg", log, render: renderer.render }) });
const request = (extra: object = {}) => ({ title: "Counter", template: "counter", settings: { from: 5 }, html: "<p>page</p>", params: { from: 5 }, width: 1920, height: 1080, fps: 30, durationSeconds: 4, startsAtSeconds: 20, ...extra });

// ---------- the store ----------

test("a graphic is made once, kept on disk with what it was made from, and found again by its file", async () => {
  const { graphics, renderer, dataDir } = store();
  const first = await graphics.create(request(), 5000);
  assert.equal(first.status, "done");
  const graphic = (first as { graphic: Graphic }).graphic;
  assert.match(graphic.id, /^gfx-[a-z0-9]{16}$/);
  assert.deepEqual([graphic.title, graphic.template, graphic.frames, graphic.durationSeconds, graphic.startsAtSeconds, graphic.changesAt], ["Counter", "counter", 120, 4, 20, [0, 30]]);
  const file = graphics.file(graphic.id)!;
  assert.equal(file, path.join(dataDir, "graphics", graphic.id, GRAPHIC_FILE));
  assert.equal(graphics.page(graphic.id), "<p>page</p>");
  assert.equal(graphics.byFile(file)!.id, graphic.id);
  assert.equal(graphics.byFile(path.join(dataDir, "graphics", graphic.id, "other.mov")), null);
  assert.equal(graphics.byFile(path.join(tmp, "elsewhere", graphic.id, GRAPHIC_FILE)), null, "a file outside the graphics folder is not ours, whatever it is called");
  assert.equal(graphics.get("../../etc"), null);
  assert.equal(graphics.get("gfx-doesnotexist00"), null);

  assert.equal(((await graphics.create(request(), 5000)) as { graphic: Graphic }).graphic.id, graphic.id);
  assert.equal(((await store(fakeRenderer({ fail: new Error("must not run") }), dataDir).graphics.create(request(), 5000)) as { graphic: Graphic }).graphic.id, graphic.id, "a later bridge finds it on disk");
  assert.equal(renderer.jobs.length, 1, "the same graphic is never rendered twice");
  const other = (await graphics.create(request({ params: { from: 6 } }), 5000)) as { graphic: Graphic };
  assert.notEqual(other.graphic.id, graphic.id, "different settings are a different graphic");
  assert.deepEqual([renderer.jobs[0]!.browser, renderer.jobs[0]!.ffmpeg, renderer.jobs[0]!.html, renderer.jobs[0]!.params], ["browser", "ffmpeg", "<p>page</p>", { from: 5 }]);
});

test("a slow render answers 'working' and finishes on its own; a failed one leaves nothing behind", async () => {
  const slow = store(fakeRenderer({ delayMs: 200 }));
  const early = await slow.graphics.create(request(), 20);
  assert.deepEqual(early, { status: "working", fraction: 0.5 });
  assert.equal((await slow.graphics.create(request(), 20)).status, "working");
  assert.equal((await slow.graphics.create(request(), 5000)).status, "done");
  assert.equal(slow.renderer.jobs.length, 1, "asking again joins the render that is running");

  const broken = store(fakeRenderer({ fail: new RenderError("The graphic's script failed: x is not defined") }));
  assert.deepEqual(await broken.graphics.create(request(), 5000), { status: "failed", message: "The graphic's script failed: x is not defined" });
  assert.deepEqual(fs.readdirSync(path.join(broken.dataDir, "graphics")), []);
  const crashed = store(fakeRenderer({ fail: new Error("ENOENT C:\\\\secret\\\\path") }));
  assert.deepEqual(await crashed.graphics.create(request(), 5000), { status: "failed", message: "The graphic could not be rendered. The bridge log has the reason." }, "an unexpected error is not passed on word for word");
});

// ---------- the tools ----------

const CAPABILITIES: Capabilities = { simulated: true, features: { "sequence.read": true, "plan.execute": true, "graphic.place": true, "clip.remove": true, markers: true } };

function world(graphics: Graphics | null, options: { waitMs?: number; features?: Record<string, boolean>; attachments?: AttachmentStore; assets?: unknown; media?: unknown } = {}) {
  const context = new ContextStore();
  const clip = (id: string, name: string, start: number, end: number, mediaPath?: string) => ({ id, name, start, end, sourceIn: 0, sourceOut: end - start, speed: 1, reversed: false, disabled: false, selected: false, kind: "video" as const, ...(mediaPath ? { mediaPath } : {}) });
  const snapshot = (extra: ReturnType<typeof clip>[] = []): ProjectSnapshot => ({
    version: 1,
    takenAt: new Date().toISOString(),
    project: { name: "P" },
    sequence: {
      id: "s", name: "Main", frameRate: 25, width: 1280, height: 720, duration: 60, markers: [], audioTracks: [],
      videoTracks: [{ index: 0, name: "V1", muted: false, clips: [clip("c1", "Game.mp4", 0, 60, path.join(tmp, "Game.mp4"))] }, { index: 1, name: "V2", muted: false, clips: [clip("c2", "Other.mp4", 40, 50), ...extra] }],
    },
  });
  context.accept(snapshot());
  const capabilities = { ...CAPABILITIES, features: options.features ?? CAPABILITIES.features };
  const history = new HistoryStore(":memory:");
  const plans = new PlanManager({ context, history, log, capabilities: () => capabilities, runCommand: async () => ({ ok: false, error: "none" }), planTimeoutMs: 1000, onChange: () => {} });
  const seen = { graphics: [] as Graphic[], plans: [] as Plan[] };
  const tools = buildEngineTools({ packs: null, prepared: new PreparedEdits(),
    context, plans, history, attachments: options.attachments ?? new AttachmentStore(fs.mkdtempSync(path.join(tmp, "att-"))), media: (options.media ?? null) as Media | null, speech: null, graphics, renderWaitMs: options.waitMs ?? 5000,
    capabilities: () => capabilities, autonomy: () => "ask", request: () => "test", onEdit: () => {}, onConfirm: (plan) => void seen.plans.push(plan), onUndo: () => {}, onGraphic: (graphic) => void seen.graphics.push(graphic), assets: (options.assets ?? null) as Assets | null, onAssets: () => {},
  });
  const call = async (name: string, input: unknown) => {
    const tool = tools.find((t) => t.name === name);
    assert.ok(tool, `the tool ${name} exists`);
    const result = await runEngineTool(tool, input);
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(result.text) as Record<string, unknown>;
    } catch {
      /* plain text */
    }
    return { ...result, json };
  };
  /** Puts a clip showing `file` on V2 from 20 to 26, as if a graphic had been placed. */
  const withClipOf = (file: string) => context.accept({ ...snapshot([clip("g1", "Counter", 20, 26, file)]), version: 2 });
  return { tools, call, seen, withClipOf };
}

test("a counter is made at the sequence's size, with its timeline times moved onto its own clock", async () => {
  const { graphics, renderer } = store();
  const { call, seen } = world(graphics);
  const made = await call("graphic_create", { title: "Carrot counter", template: "counter", settings: { label: "Carrots left", from: 3, eventsAt: [22, 21, 24.5] }, startsAtSeconds: 20, durationSeconds: 6 });
  assert.equal(made.isError, false, made.text);
  const job = renderer.jobs[0]!;
  assert.deepEqual([job.width, job.height, job.fps, job.durationSeconds], [1280, 720, 25, 6], "the open sequence decides the picture");
  assert.deepEqual((job.params as { eventsAt: number[] }).eventsAt, [1, 2, 4.5]);
  assert.equal((job.params as { step: number }).step, -1, "defaults are filled in before the page sees the settings");
  assert.match(job.html, /function drawBurst/, "a template comes with the shared helpers");
  assert.match(String(made.json!.status), /^MADE\. It is not on the timeline yet/);
  assert.deepEqual([made.json!.title, made.json!.startsAtSeconds, made.json!.durationSeconds, made.json!.template], ["Carrot counter", 20, 6, "counter"]);
  assert.match(String(made.json!.next), /"type":"graphic.place","graphicId":"gfx-/);
  assert.deepEqual(seen.graphics.map((g) => g.title), ["Carrot counter"], "the chat is told, so the person gets a preview");
  assert.deepEqual((graphics.get(String(made.json!.graphicId))!.settings as { eventsAt: number[] }).eventsAt, [22, 21, 24.5], "the record keeps the settings as they were asked for");
});

test("settings that do not fit, and events outside the graphic, are refused with the reason and nothing is rendered", async () => {
  const { graphics, renderer } = store();
  const { call } = world(graphics);
  const outside = await call("graphic_create", { title: "C", template: "counter", settings: { from: 3, eventsAt: [21, 27, 12] }, startsAtSeconds: 20, durationSeconds: 6 });
  assert.equal(outside.isError, true);
  assert.match(outside.text, /2 times in the settings fall outside the graphic, which runs from 20 to 26 on the timeline: 12, 27\./);
  assert.match((await call("graphic_create", { title: "C", template: "counter", settings: { from: "five", eventsAt: [] }, durationSeconds: 2 })).text, /do not fit the "counter" template: from: /);
  assert.match((await call("graphic_create", { title: "C", template: "sparkles", settings: {}, durationSeconds: 2 })).text, /no template called "sparkles"/);
  assert.match((await call("graphic_create", { title: "C", durationSeconds: 2 })).text, /say what to make/);
  assert.match((await call("graphic_create", { title: "C", template: "title", settings: { text: "x" } })).text, /durationSeconds is needed/);
  assert.match((await call("graphic_create", { title: "C", template: "title", html: "<p>a page of my own</p>", durationSeconds: 2 })).text, /template or html, not both/);
  assert.match((await call("graphic_create", { title: "C", basedOn: "gfx-0000000000000000" })).text, /no graphic with the id/);
  assert.match((await call("graphic_create", { title: "C", template: "title", settings: { text: "x" }, durationSeconds: 500 })).text, /INVALID INPUT/);
  assert.equal(renderer.jobs.length, 0);
});

test("a changed version keeps everything that was not changed, and Claude's own page is passed through as written", async () => {
  const { graphics, renderer } = store();
  const { call, seen } = world(graphics);
  const first = await call("graphic_create", { title: "Counter", template: "counter", settings: { label: "Left", from: 5, eventsAt: [21, 22] }, startsAtSeconds: 20, durationSeconds: 4 });
  const second = await call("graphic_create", { title: "Counter", basedOn: first.json!.graphicId, settings: { color: "#ff0000", position: "bottom-left" } });
  assert.equal(second.isError, false, second.text);
  assert.notEqual(second.json!.graphicId, first.json!.graphicId);
  const params = renderer.jobs[1]!.params as Record<string, unknown>;
  assert.deepEqual([params.label, params.from, params.eventsAt, params.color, params.position], ["Left", 5, [1, 2], "#ff0000", "bottom-left"]);
  assert.deepEqual([second.json!.startsAtSeconds, second.json!.durationSeconds], [20, 4]);

  const page = `<div id="x"></div><script>window.vibeFrame = (t) => { document.getElementById("x").textContent = VIBE.params.word; };</script>`;
  const own = await call("graphic_create", { title: "Mine", html: page, settings: { word: "hello" }, durationSeconds: 2 });
  assert.equal(own.json!.ownPage, true);
  assert.deepEqual([renderer.jobs[2]!.html, renderer.jobs[2]!.params], [page, { word: "hello" }]);
  const again = await call("graphic_create", { title: "Mine", basedOn: own.json!.graphicId, durationSeconds: 3 });
  assert.deepEqual([renderer.jobs[3]!.html, renderer.jobs[3]!.durationSeconds], [page, 3], "a version of an own page starts from that page");
  assert.equal(seen.graphics.length, 4);
  assert.equal(again.isError, false);
});

test("a render that is still running is reported as such, not as a finished graphic", async () => {
  const { graphics } = store(fakeRenderer({ delayMs: 150 }));
  const { call, seen } = world(graphics, { waitMs: 10 });
  const input = { title: "T", template: "title", settings: { text: "Hello" }, durationSeconds: 3 };
  const waiting = await call("graphic_create", input);
  assert.match(String(waiting.json!.status), /^STILL RENDERING/);
  assert.equal(waiting.json!.graphicId, undefined);
  assert.equal(seen.graphics.length, 0);
  await sleep(250);
  assert.match(String((await call("graphic_create", input)).json!.status), /^MADE/);
});

test("placing a graphic takes its file, name and length from the bridge's record, whatever the model sends", async () => {
  const { graphics } = store();
  const { call, seen } = world(graphics);
  const made = await call("graphic_create", { title: "Carrot counter", template: "counter", settings: { from: 3, eventsAt: [21] }, startsAtSeconds: 20, durationSeconds: 6 });
  const graphicId = String(made.json!.graphicId);
  const placed = await call("timeline_edit", { title: "Add the counter", snapshotVersion: 1, operations: [{ type: "graphic.place", graphicId, trackIndex: 1, start: 20, file: "C:\\Windows\\System32\\evil.mov", name: "Injected", duration: 999 }] });
  assert.equal(placed.isError, false, placed.text);
  const operation = seen.plans[0]!.operations[0]!;
  assert.deepEqual(operation.operation, { type: "graphic.place", graphicId, trackIndex: 1, start: 20, file: graphics.file(graphicId), name: "Carrot counter", duration: 6 });
  assert.equal(operation.description, 'Put the graphic "Carrot counter" on V2 at 00:00:20:00 (6 s)');
  assert.equal(operation.destructive, false);

  const edit = (operations: unknown[]) => call("timeline_edit", { title: "x", snapshotVersion: 1, operations });
  assert.match((await edit([{ type: "graphic.place", graphicId: "gfx-0000000000000000", trackIndex: 1, start: 20 }])).text, /no graphic with the id gfx-0000000000000000/);
  assert.match((await edit([{ type: "graphic.place", graphicId, trackIndex: 1, start: 30 }])).text, /was timed for a start at 20 seconds; placed at 30 its events would land at the wrong moments/);
  assert.match((await edit([{ type: "graphic.place", graphicId, trackIndex: 0, start: 20 }])).text, /overlap "Game.mp4"/);
  assert.match((await edit([{ type: "graphic.place", graphicId, trackIndex: 7, start: 20 }])).text, /no video track 8/);
  assert.match((await edit([{ type: "graphic.place", graphicId: "../x", trackIndex: 1, start: 20 }])).text, /INVALID INPUT/);
  const title = await call("graphic_create", { title: "Title", template: "title", settings: { text: "Hi" }, startsAtSeconds: 2, durationSeconds: 3 });
  assert.equal((await edit([{ type: "graphic.place", graphicId: title.json!.graphicId, trackIndex: 1, start: 30 }])).isError, false, "a graphic with no timed events can go anywhere");
});

test("only a clip that shows one of our graphics can be taken off without asking the way clip.remove does", async () => {
  const { graphics } = store();
  const { call, seen, withClipOf } = world(graphics);
  const made = await call("graphic_create", { title: "Counter", template: "counter", settings: { from: 3, eventsAt: [21] }, startsAtSeconds: 20, durationSeconds: 6 });
  withClipOf(graphics.file(String(made.json!.graphicId))!);
  const read = await call("sequence_read", {});
  const clips = (read.json!.tracks as Array<{ clips: Array<{ clipId: string; graphicId?: string }> }>).flatMap((t) => t.clips);
  assert.deepEqual(clips.map((c) => [c.clipId, c.graphicId]), [["c1", undefined], ["c2", undefined], ["g1", made.json!.graphicId]], "the timeline says which clips are graphics, and which graphic");
  assert.ok((read.json!.operationsAvailableNow as string[]).includes("graphic.place"));

  const edit = (operations: unknown[]) => call("timeline_edit", { title: "x", snapshotVersion: 2, operations });
  assert.match((await edit([{ type: "graphic.remove", clipId: "c1" }])).text, /"Game.mp4" is not a text or graphic Vibe Editor made/);
  assert.match((await edit([{ type: "graphic.remove", clipId: "c2" }])).text, /"Other.mp4" is not a text or graphic/);
  assert.match((await edit([{ type: "graphic.remove", clipId: "nope" }])).text, /not on the timeline/);
  assert.equal(seen.plans.length, 0);

  const swap = await edit([{ type: "graphic.remove", clipId: "g1" }, { type: "graphic.place", graphicId: made.json!.graphicId, trackIndex: 1, start: 20 }]);
  assert.equal(swap.isError, false, swap.text);
  assert.deepEqual(seen.plans[0]!.operations.map((o) => [o.description, o.destructive]), [['Take the graphic "Counter" on V2 off the timeline', false], ['Put the graphic "Counter" on V2 at 00:00:20:00 (6 s)', false]], "replacing a graphic in the same place is one edit");
});

test("the graphic tools exist only when graphics can be rendered, and placing needs a Premiere that can", async () => {
  const names = (graphics: Graphics | null, features?: Record<string, boolean>) => world(graphics, { features }).tools.map((t) => t.name);
  const { graphics } = store();
  assert.ok(names(graphics).includes("graphic_create") && names(graphics).includes("graphics_templates"));
  assert.ok(!names(null).some((name) => name.startsWith("graphic")));
  const without = world(null);
  assert.ok(!((await without.call("sequence_read", {})).json!.operationsAvailableNow as string[]).some((type) => type.startsWith("graphic.")), "with no renderer, placing is not offered either");
  assert.match((await without.call("timeline_edit", { title: "x", snapshotVersion: 1, operations: [{ type: "graphic.place", graphicId: "gfx-0000000000000000", trackIndex: 1, start: 0 }] })).text, /no graphic with the id/);

  const cannotPlace = world(graphics, { features: { "sequence.read": true, "plan.execute": true } });
  assert.ok(cannotPlace.tools.some((t) => t.name === "graphic_create"), "a graphic can still be made and previewed");
  const made = await cannotPlace.call("graphic_create", { title: "T", template: "title", settings: { text: "Hi" }, durationSeconds: 2 });
  assert.match((await cannotPlace.call("timeline_edit", { title: "x", snapshotVersion: 1, operations: [{ type: "graphic.place", graphicId: made.json!.graphicId, trackIndex: 1, start: 0 }] })).text, /"Place graphic" is not available in this version of Premiere/);

  const listed = await world(graphics).call("graphics_templates", {});
  assert.deepEqual((listed.json!.templates as Array<{ template: string }>).map((t) => t.template), ["counter", "title", "lower-third", "caption", "burst", "flash", "look", "tv-lines", "neon", "pixels", "safe-zones", "path-text", "title-card", "shapes-3d", "carousel"]);
  assert.match(SYSTEM_PROMPT, /Every time you give is a timeline time/);
  assert.match(SYSTEM_PROMPT, /never imitate a logo, a character or a game's own art/);
});

test("a carousel gets the pictures themselves; the record keeps their ids, and what is not a picture is refused", async () => {
  const { graphics, renderer } = store();
  const attachments = new AttachmentStore(fs.mkdtempSync(path.join(tmp, "att-")));
  const add = (name: string, mime: string, body: string) => attachments.save(name, mime, Readable.from([Buffer.from(body)]));
  const png = await add("a.png", "image/png", "PNG!");
  const heic = await add("b.heic", "image/heic", "HEIC");
  const note = await add("c.txt", "text/plain", "words");
  const assetFile = path.join(tmp, "asset.jpg");
  fs.writeFileSync(assetFile, "JPG!");
  const assets = { get: (id: string) => (id === "ast-1" ? { id, title: "Library picture", media: "image", mime: "image/jpeg" } : null), file: () => assetFile };
  const asked: unknown[] = [];
  const media = { frames: async (...args: unknown[]) => (asked.push(args), [{ atSeconds: 0, jpeg: Buffer.from("MADE") }]), sheet: async () => null };
  const { call } = world(graphics, { attachments, assets, media });
  const make = (pictures: string[]) => call("graphic_create", { title: "Pictures", template: "carousel", settings: { pictures }, durationSeconds: 4 });

  const made = await make([png.id, "ast-1", heic.id]);
  assert.equal(made.isError, false, made.text);
  const b64 = (s: string) => Buffer.from(s).toString("base64");
  assert.deepEqual((renderer.jobs[0]!.params as { pictures: string[] }).pictures, [`data:image/png;base64,${b64("PNG!")}`, `data:image/jpeg;base64,${b64("JPG!")}`, `data:image/jpeg;base64,${b64("MADE")}`], "a format browsers cannot show is turned into a JPEG");
  assert.deepEqual((asked[0] as unknown[]).slice(1), [[0], 1600]);
  assert.deepEqual((graphics.get(String(made.json!.graphicId))!.settings as { pictures: string[] }).pictures, [png.id, "ast-1", heic.id]);

  assert.match((await make([png.id, note.id])).text, /Nothing was made\. "c\.txt" is not a picture/);
  assert.match((await make([png.id, "C:/Windows/win.ini"])).text, /no attached file or library picture with the id "C:\/Windows\/win\.ini"/);
  assert.equal(renderer.jobs.length, 1);
});

test("a warning about flashing reaches Claude, soft overlays are marked for the encoder, and new timed graphics keep their start", async () => {
  const { graphics, renderer } = store();
  const { call } = world(graphics);
  const risky = await call("graphic_create", { title: "F", template: "flash", settings: { at: [10, 10.2, 10.4, 10.6] }, startsAtSeconds: 9, durationSeconds: 3 });
  assert.match(String(risky.json!.caution), /photosensitive epilepsy/);
  const calm = await call("graphic_create", { title: "F", template: "flash", settings: { at: [10] }, startsAtSeconds: 9, durationSeconds: 3 });
  assert.equal(calm.json!.caution, undefined);
  await call("graphic_create", { title: "L", template: "look", settings: { look: "film" }, durationSeconds: 3 });
  assert.deepEqual(renderer.jobs.map((job) => job.soft ?? false), [true, true, true]);
  const moved = await call("timeline_edit", { title: "x", snapshotVersion: 1, operations: [{ type: "graphic.place", graphicId: calm.json!.graphicId, trackIndex: 1, start: 20 }] });
  assert.match(moved.text, /was timed for a start at 9 seconds/);
  assert.match(SYSTEM_PROMPT, /cannot see or change what is under it/);
});

// ---------- the preview over HTTP ----------

test("a graphic's preview is served to the paired interface only", async () => {
  const { graphics } = store();
  const made = (await graphics.create(request(), 5000)) as { graphic: Graphic };
  const dataDir = path.join(tmp, "bridge");
  const bridge = await startBridge({ host: "127.0.0.1", port: 0, dataDir, uiDir: tmp, allowedOrigins: [], authTimeoutMs: 500, commandTimeoutMs: 300, planTimeoutMs: 2000, logToConsole: false }, log, { engines: () => [new ClaudeApiEngine({ apiKey: () => null, log })], media: null, graphics });
  try {
    const token = async (role: string) => ((await (await fetch(`http://127.0.0.1:${bridge.port}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: bridge.key, role, name: "t" }) })).json()) as { token: string }).token;
    const get = (id: string, bearer?: string) => fetch(`http://127.0.0.1:${bridge.port}/api/graphics/${id}/preview`, { headers: bearer ? { Authorization: `Bearer ${bearer}` } : {} });
    assert.equal((await get(made.graphic.id)).status, 401);
    assert.equal((await get(made.graphic.id, await token("executor"))).status, 401);
    const ui = await token("ui");
    const ok = await get(made.graphic.id, ui);
    assert.deepEqual([ok.status, ok.headers.get("content-type"), await ok.text()], [200, "video/mp4", "preview"]);
    assert.equal((await get("gfx-0000000000000000", ui)).status, 404);
    assert.equal((await fetch(`http://127.0.0.1:${bridge.port}/api/graphics/..%2F..%2Fsettings/preview`, { headers: { Authorization: `Bearer ${ui}` } })).status, 404);
  } finally {
    await bridge.stop();
  }
});
