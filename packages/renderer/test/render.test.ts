// The renderer: frame-exact timing, repeatability, transparency, and that a page cannot reach
// the network. These run a real browser and FFmpeg, and are skipped when either is missing.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { RenderError, TEMPLATES, describeTemplates, findBrowser, findTemplate, render, templateHtml, wrapDocument } from "../src/index.ts";
import type { RenderResult } from "../src/index.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-render-test-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const browser = findBrowser();
function findFfmpeg(): string | null {
  const exe = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const dirs = [process.env.VIBE_FFMPEG_PATH, ...(process.env.PATH ?? "").split(path.delimiter)].filter((d): d is string => !!d);
  return dirs.map((d) => (d.toLowerCase().endsWith(exe) ? d : path.join(d, exe))).find((f) => fs.existsSync(f)) ?? null;
}
const ffmpeg = findFfmpeg();
const real = { skip: browser && ffmpeg ? false : "needs Chrome or Edge, and FFmpeg" };

let n = 0;
const draw = (html: string, params: unknown, seconds: number, size: { width?: number; height?: number; fps?: number } = {}) =>
  render({ html, params, width: size.width ?? 640, height: size.height ?? 360, fps: size.fps ?? 30, durationSeconds: seconds, outDir: path.join(tmp, `r${n++}`), browser: browser!, ffmpeg: ffmpeg! });
/** The pixels of chosen frames, as RGBA. */
function frames(file: string, numbers: number[], width = 640, height = 360): Buffer[] {
  const raw = execFileSync(ffmpeg!, ["-v", "error", "-i", file, "-vf", `select='${numbers.map((f) => `eq(n\\,${f})`).join("+")}'`, "-fps_mode", "passthrough", "-pix_fmt", "rgba", "-f", "rawvideo", "pipe:1"], { maxBuffer: 1 << 28 });
  const size = width * height * 4;
  assert.equal(raw.length, size * numbers.length, "every asked-for frame exists");
  return numbers.map((_, i) => raw.subarray(i * size, (i + 1) * size));
}
/** one red pixel */
const RED = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
const stateAt = (result: RenderResult, frame: number) => result.states.filter((s) => s.frame <= frame).pop()?.state ?? "";
const valueAt = (result: RenderResult, frame: number) => Number(/^v=(-?\d+)/.exec(stateAt(result, frame))?.[1]);

// ---------- no browser needed ----------

test("settings put into the page cannot break out of the script that carries them", () => {
  const html = wrapDocument("<!doctype html><body>hi</body>", { width: 1, height: 1, params: { text: "</script><script>alert(1)</script>" } });
  assert.equal(html.match(/<\/script>/g)!.length, 1, "only the wrapper's own closing tag");
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.ok(html.indexOf("Content-Security-Policy") < html.indexOf("hi"), "the policy comes before anything the page brings");
  assert.doesNotMatch(html.slice(20), /<!doctype/i);
});

test("every template has a page, describes its settings, and fills in sensible defaults", () => {
  assert.deepEqual(TEMPLATES.map((t) => t.id), ["counter", "title", "lower-third", "caption", "burst", "flash", "look", "tv-lines", "neon", "pixels", "safe-zones", "path-text", "title-card", "shapes-3d", "carousel"]);
  for (const template of TEMPLATES) assert.match(templateHtml(template.id), /window\.vibeFrame = /);
  const described = describeTemplates().find((t) => t.template === "counter")!;
  assert.deepEqual((described.settings as { required: string[] }).required.sort(), ["eventsAt", "from"]);
  const counter = findTemplate("counter")!.params.parse({ from: 5, eventsAt: [3, 1] });
  assert.deepEqual([counter.step, counter.position, counter.color, counter.burst], [-1, "top-right", "#ffffff", false]);
  assert.equal(findTemplate("title")!.params.safeParse({ text: "x", color: "red" }).success, false, "colours are #rrggbb only, so nothing else reaches the page's CSS");
  assert.equal(findTemplate("counter")!.params.safeParse({ from: 5, eventsAt: [1], extra: 1 }).success, true);
  assert.equal(findTemplate("nope"), null);
});

test("timeline times in a template's settings are moved to the graphic's own clock", () => {
  const counter = { eventsAt: [22, 21, 25] };
  assert.deepEqual(findTemplate("counter")!.shift(counter, -20), [1, 2, 5]);
  assert.deepEqual(counter.eventsAt, [1, 2, 5]);
  const caption = { lines: [{ text: "a", from: 10, to: 12 }] };
  assert.deepEqual(findTemplate("caption")!.shift(caption, -10), [0, 2]);
  const burst = { bursts: [{ at: 4, x: 0.5, y: 0.5 }] };
  assert.deepEqual(findTemplate("burst")!.shift(burst, -5), [-1], "a time before the graphic starts is reported, for the caller to refuse");
  assert.deepEqual(findTemplate("title")!.shift({}, -5), []);
  for (const [id, key] of [["flash", "at"], ["pixels", "at"], ["tv-lines", "glitchesAt"]] as const) {
    const settings = { [key]: [12, 11] };
    assert.deepEqual(findTemplate(id)!.shift(settings, -10), [1, 2], id);
    assert.deepEqual(settings[key], [1, 2], id);
    assert.equal(findTemplate(id)!.timed, true, id);
  }
});

test("sizes, rates and lengths outside what can be rendered are refused before a browser starts", async () => {
  const job = { html: "<p>x</p>", params: {}, width: 640, height: 360, fps: 30, durationSeconds: 1, outDir: path.join(tmp, "never"), browser: "none", ffmpeg: "none" };
  await assert.rejects(render({ ...job, durationSeconds: 181 }), /at most 180 seconds/);
  await assert.rejects(render({ ...job, width: 9000 }), RenderError);
  await assert.rejects(render({ ...job, fps: 0 }), RenderError);
  await assert.rejects(render({ ...job, fps: 120, durationSeconds: 150 }), /frames/);
  assert.equal(fs.existsSync(job.outDir), false);
});

// ---------- real renders ----------

test("a counter changes on exactly the frame of each event, in its state and in its pixels", real, async () => {
  // 30 fps: events at 1 s (frame 30) and 2.0333 s (frame 61)
  const params = findTemplate("counter")!.params.parse({ label: "Left", from: 5, eventsAt: [1, 61 / 30], position: "center" });
  const result = await draw(templateHtml("counter"), params, 3);
  assert.equal(result.frames, 90);
  assert.deepEqual([29, 30, 60, 61, 89].map((f) => valueAt(result, f)), [5, 4, 4, 3, 3]);
  assert.ok(result.drawn < result.frames / 2, `frames where nothing moves are reused, not drawn again (${result.drawn} of ${result.frames} drawn)`);

  const [f20, f29, f30, f55, f60, f61] = frames(result.file, [20, 29, 30, 55, 60, 61]);
  assert.ok(f20!.equals(f29!), "nothing changes before the event");
  assert.ok(!f29!.equals(f30!), "the picture changes on the event's frame");
  assert.ok(f55!.equals(f60!), "and holds until the next one");
  assert.ok(!f60!.equals(f61!));
});

test("the same graphic renders to the same pixels twice, with a transparent background", real, async () => {
  const params = findTemplate("burst")!.params.parse({ bursts: [{ at: 0.2 }] });
  const a = await draw(templateHtml("burst"), params, 1);
  const b = await draw(templateHtml("burst"), params, 1);
  const hash = (file: string) => createHash("sha256").update(Buffer.concat(frames(file, [0, 10, 15, 25]))).digest("hex");
  assert.equal(hash(a.file), hash(b.file), "moving pieces land in the same place on every render");

  const [empty, bursting] = frames(a.file, [0, 12]);
  assert.ok(empty!.every((byte) => byte === 0), "before the burst every pixel is fully transparent");
  const alpha = (frame: Buffer, x: number, y: number) => frame[(y * 640 + x) * 4 + 3]!;
  assert.equal(alpha(bursting!, 2, 2), 0, "the corner stays transparent");
  let opaque = 0;
  for (let i = 3; i < bursting!.length; i += 4) if (bursting![i]! > 200) opaque++;
  assert.ok(opaque > 200, "the pieces themselves are opaque");
  assert.ok(fs.statSync(a.preview).size > 1000, "a small copy for the chat is written too");
});

test("CSS animations are stepped to each frame's time, and fractional frame rates are exact", real, async () => {
  const html = `<style>#b{position:absolute;top:0;left:0;width:40px;height:40px;background:#f00;animation:m 1s linear forwards}@keyframes m{to{transform:translateX(600px)}}</style><div id="b"></div>`;
  const result = await draw(html, {}, 1, { fps: 30000 / 1001 });
  assert.equal(result.frames, 30);
  const rate = execFileSync(path.join(path.dirname(ffmpeg!), process.platform === "win32" ? "ffprobe.exe" : "ffprobe"), ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate,codec_name,pix_fmt", "-of", "csv=p=0", result.file]).toString().trim();
  assert.match(rate, /^prores,yuva444p1[02]le,30000\/1001$/);
  // at frame 15 of 29.97 the box has travelled 15/29.97 of 600 px: its left edge is at x = 300
  const [middle] = frames(result.file, [15]);
  const red = (x: number) => middle![(10 * 640 + x) * 4]! > 200 && middle![(10 * 640 + x) * 4 + 3]! > 200;
  assert.ok(!red(296) && red(304) && red(336) && !red(344), "the box is where the animation puts it at that instant");
});

test("a page cannot reach the network, even this computer's own", real, async () => {
  let hits = 0;
  const server = http.createServer((_req, res) => (hits++, res.end("ok")));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const html = `<img src="http://127.0.0.1:${port}/img.png"><script src="http://127.0.0.1:${port}/x.js"></script><link rel="stylesheet" href="http://127.0.0.1:${port}/x.css">
<script>let got = "pending"; fetch("http://127.0.0.1:${port}/fetch").then(() => got = "reached", () => got = "blocked");
new Image().src = "http://localhost:${port}/pixel"; try { navigator.sendBeacon("http://127.0.0.1:${port}/beacon"); } catch (e) {}
window.vibeFrame = async () => { await new Promise((r) => setTimeout(r, 30)); return got; };</script>`;
  const result = await draw(html, {}, 0.5);
  server.close();
  assert.equal(hits, 0, "nothing arrived at the server");
  assert.equal(stateAt(result, result.frames - 1), "blocked");
});

test("a page whose script fails is reported in plain words and leaves no file", real, async () => {
  const outDir = path.join(tmp, "broken");
  await assert.rejects(
    render({ html: `<script>window.vibeFrame = (t) => { if (t > 0.1) throw new Error("no such element"); };</script>`, params: {}, width: 320, height: 180, fps: 30, durationSeconds: 1, outDir, browser: browser!, ffmpeg: ffmpeg! }),
    (error: Error) => error instanceof RenderError && /The graphic's script failed: .*no such element/.test(error.message),
  );
  assert.equal(fs.existsSync(path.join(outDir, "graphic.mov")), false);
});

/** The settings take short ids; the bridge swaps in the pictures after checking them, and so does this. */
function withPictures(params: { parse(x: unknown): unknown }, settings: any): unknown {
  return settings.pictures ? { ...(params.parse({ ...settings, pictures: settings.pictures.map((_: string, i: number) => `p${i}`) }) as object), pictures: settings.pictures } : params.parse(settings);
}

test("every template renders with only its required settings", real, async () => {
  const minimal: Record<string, unknown> = {
    counter: { from: 3, eventsAt: [0.5], burst: true },
    title: { text: "Title", subtitle: "Second line", style: "type" },
    "lower-third": { name: "A Name", role: "A role", side: "right" },
    caption: { lines: [{ text: "One line", from: 0.1, to: 0.9 }] },
    burst: { bursts: [{ at: 0.1 }], shape: "circle" },
    flash: { at: [0.6] },
    look: { look: "film" },
    "tv-lines": {},
    neon: { text: "Open" },
    pixels: { style: "cover", at: [0.6] },
    "safe-zones": { guide: "tv" },
    "path-text": { text: "Along the line", motion: "still" },
    "title-card": { text: "A title", design: "paper" },
    "shapes-3d": { shape: "cube" },
    carousel: { pictures: [RED, RED] },
  };
  for (const template of TEMPLATES) {
    const result = await draw(templateHtml(template.id), withPictures(template.params, minimal[template.id]), 1.2, { width: 480, height: 270 });
    const [frame] = frames(result.file, [20], 480, 270);
    assert.ok(frame!.some((byte) => byte !== 0), `${template.id} draws something`);
  }
});

const MADE = (id: string, settings: object) => findTemplate(id)!.params.parse(settings);
const alphas = (frame: Buffer) => {
  let least = 255, most = 0;
  for (let i = 3; i < frame.length; i += 4) { least = Math.min(least, frame[i]!); most = Math.max(most, frame[i]!); }
  return [least, most];
};

test("a flash and a pixel cover hide the whole picture on the exact frame of their moment, and nothing before", real, async () => {
  for (const [id, settings] of [["flash", { at: [1], style: "flash" }], ["flash", { at: [1], style: "burn" }], ["flash", { at: [1], style: "blink" }], ["pixels", { at: [1], style: "cover" }]] as const) {
    const result = await draw(templateHtml(id), MADE(id, settings), 2);
    const [first, moment, last] = frames(result.file, [0, 30, 59]);
    const name = `${id} ${settings.style}`;
    assert.deepEqual(alphas(first!), [0, 0], name);
    assert.ok(alphas(moment!)[0]! >= 254, `${name}: the cut is hidden on frame 30 (least opaque ${alphas(moment!)[0]})`);
    assert.deepEqual(alphas(last!), [0, 0], name);
    assert.ok(result.states.some((s) => s.frame === 30), `${name}: the moment is one of the frames shown for checking`);
  }
});

test("moving grain is a short loop of pictures, the same on every render", real, async () => {
  const params = MADE("look", { look: "faded" });
  const a = await draw(templateHtml("look"), params, 2);
  const b = await draw(templateHtml("look"), params, 2);
  assert.ok(a.drawn < 20, `${a.drawn} pictures drawn for ${a.frames} frames`);
  const [one, two] = [frames(a.file, [3, 40]), frames(b.file, [3, 40])];
  assert.ok(one[0]!.equals(two[0]!) && one[1]!.equals(two[1]!));
  assert.deepEqual(a.states.filter((s) => s.state.startsWith("loop:")), [], "a loop is not a change worth showing");
});

test("a look is see-through everywhere, so the footage always shows", real, async () => {
  for (const look of ["warm", "night", "dream", "light-leak"]) {
    const result = await draw(templateHtml("look"), MADE("look", { look }), 0.5);
    assert.ok(alphas(frames(result.file, [7])[0]!)[1]! < 250, look);
  }
});

test("a long title is made smaller until it fits a tall picture", real, async () => {
  for (const design of ["paper", "ink", "marker", "stamp", "split", "kinetic", "gradient", "glass"]) {
    const result = await draw(templateHtml("title-card"), MADE("title-card", { design, text: "Extraordinarily uncompromising headline" }), 2, { width: 270, height: 480 });
    const [frame] = frames(result.file, [40], 270, 480);
    const solid = (x: number) => { for (let y = 0; y < 480; y++) if (frame![(y * 270 + x) * 4 + 3]! > 200) return true; return false; };
    assert.ok(!solid(0) && !solid(269), `${design} runs off the side`);
  }
});

test("a picture that cannot be opened is reported, not left out", real, async () => {
  const params = { ...(MADE("carousel", { pictures: ["a", "b"] }) as object), pictures: [RED, "data:image/png;base64,AAAA"] };
  await assert.rejects(draw(templateHtml("carousel"), params, 1), /pictures could not be opened/);
});

test("flashing faster than three times a second carries a warning; ordinary use does not", () => {
  const caution = (id: string, settings: object) => findTemplate(id)!.caution?.(MADE(id, settings)) ?? null;
  assert.equal(caution("flash", { at: [1, 2, 3, 4, 5] }), null);
  assert.match(caution("flash", { at: [1, 1.2, 1.4, 1.6] })!, /seizures/);
  assert.match(caution("flash", { at: [1], style: "strobe", length: 1.5 })!, /seizures/);
  assert.match(caution("tv-lines", { glitchesAt: [1, 1.3, 1.6, 1.9] })!, /seizures/);
  assert.equal(caution("title", { text: "x" }), null);
});

test("caption styles follow the voice: one state per word, and a line without word times still shows", real, async () => {
  const caption = findTemplate("caption")!;
  const line = { text: "مرحبا بكم جميعا", from: 0.5, to: 2, words: [{ at: 0.4, text: "مرحبا" }, { at: 0.9, text: "بكم" }, { at: 1.4, text: "جميعا" }] };
  const shifted = { lines: [structuredClone({ ...line, from: 10.5, to: 12, words: line.words.map((w) => ({ ...w, at: w.at + 10 })) })] };
  caption.shift(shifted, -10);
  assert.deepEqual(shifted.lines[0]!.words.map((w) => Math.round(w.at * 10) / 10), [0.5, 0.9, 1.4], "a word never comes before its line");
  for (const style of ["highlight", "fill", "build", "word"]) {
    const drawn = await draw(templateHtml("caption"), caption.params.parse({ lines: [line], style }), 2.5);
    const at = (seconds: number) => stateAt(drawn, Math.round(seconds * 30));
    assert.deepEqual([at(0.2), at(0.8).split("#")[0], at(1.2), at(1.8), at(2.2)], ["none", "line=0.0", "line=0.1", "line=0.2", "none"], style);
    const [early, late] = frames(drawn.file, [24, 54]);
    assert.ok(!early!.equals(late!), `${style} looks different once later words are said`);
  }
  const plain = await draw(templateHtml("caption"), caption.params.parse({ lines: [{ text: "No word times", from: 0, to: 1 }], style: "highlight" }), 1);
  assert.ok(frames(plain.file, [20])[0]!.some((v) => v > 200), "the whole line is drawn");
});
