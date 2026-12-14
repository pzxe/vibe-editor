// Making files: pictures, video and sound with real FFmpeg, documents, sounds from nothing, and
// links. Set FFMPEG_DIR to a folder with ffmpeg and ffprobe to try another build than the one on
// the path (the one that ships lacks several filters).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { checkLink, fetchLink, findLinks, isPublic, pageText, sniffMedia } from "../src/assets/links.ts";
import { readCommons } from "../src/assets/providers/commons.ts";
import "../src/engines/tools.ts"; // first: the two files refer to each other
import { beatsPerMinute } from "../src/engines/more-tools.ts";
import { asText, readCsv, readDocument, spreadsheet, wordDocument } from "../src/files/documents.ts";
import { pdfPages } from "../src/files/pdf.ts";
import { readZip, writeZip } from "../src/files/zip.ts";
import { createMedia, findFfmpeg } from "../src/media/ffmpeg.ts";
import { MakeSchema } from "../src/media/make.ts";
import type { MakeSpec } from "../src/media/make.ts";
import { SOUND_KINDS, synthesise } from "../src/media/synth.ts";

const bundled = process.env.FFMPEG_DIR;
const programs = bundled ? { ffmpeg: path.join(bundled, "ffmpeg.exe"), ffprobe: path.join(bundled, "ffprobe.exe") } : findFfmpeg();
const needsFfmpeg = { skip: programs ? false : "FFmpeg is not installed" };
const media = programs ? createMedia(programs) : null!;
// A folder name with the characters that mean something inside a filter.
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "vibe make's, [x] "));
after(() => fs.rmSync(folder, { recursive: true, force: true }));
const at = (name: string) => path.join(folder, name);

function source(): string {
  const file = at("source.mov");
  if (!fs.existsSync(file)) {
    const made = spawnSync(programs!.ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=red:s=320x180:r=25:d=2", "-f", "lavfi", "-i", "color=0x00ff00:s=160x180:r=25:d=2", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-filter_complex", "[0][1]overlay=160:0[v]", "-map", "[v]", "-map", "2:a", "-c:v", "prores_ks", "-c:a", "pcm_s16le", file]);
    assert.equal(made.status, 0, String(made.stderr));
  }
  return file;
}

/** The colour of one spot, as [r, g, b, alpha]. */
function spot(file: string, x: number, y: number, seconds = 0): number[] {
  const { stdout, stderr } = spawnSync(programs!.ffmpeg, ["-v", "error", "-ss", String(seconds), "-i", file, "-frames:v", "1", "-vf", `format=rgba,crop=1:1:${x}:${y}`, "-f", "rawvideo", "-"]);
  assert.equal(stdout.length, 4, String(stderr));
  return [...stdout];
}
const near = (a: number[], b: number[], by = 25) => assert.ok(b.every((value, i) => Math.abs(a[i]! - value) <= by), `${a} is not ${b}`);
let count = 0;
async function make(spec: Partial<MakeSpec> & Pick<MakeSpec, "format">, file = source(), extra = {}): Promise<string> {
  const out = at(`out-${++count}.${spec.format}`);
  await media.make(MakeSchema.parse(spec), file, out, extra);
  return out;
}

test("every format is written and has what it should", needsFfmpeg, async () => {
  for (const format of ["mp4", "mov", "webm", "gif", "png", "jpg", "mp3", "wav", "m4a", "flac", "ogg"] as const) {
    const info = await media.probe(await make({ format, from: 0.5, to: 1.5 }));
    const picture = !["mp3", "wav", "m4a", "flac", "ogg"].includes(format);
    assert.equal(info.video !== null, picture, format);
    if (picture) assert.deepEqual([info.video!.width, info.video!.height], [320, 180], format);
    assert.equal(info.hasAudio, !["gif", "png", "jpg"].includes(format), format);
    if (!["png", "jpg"].includes(format)) assert.ok(Math.abs(info.durationSeconds! - 1) < 0.15, `${format}: ${info.durationSeconds}`);
  }
});

test("speed, reverse, size, turning and cropping", needsFfmpeg, async () => {
  const fast = await media.probe(await make({ format: "mp4", speed: 4 }));
  assert.ok(Math.abs(fast.durationSeconds! - 0.5) < 0.15, `${fast.durationSeconds}`);
  const slow = await media.probe(await make({ format: "mp4", speed: 0.4, reverse: true }));
  assert.ok(Math.abs(slow.durationSeconds! - 5) < 0.2, `${slow.durationSeconds}`);
  for (const fit of ["cover", "contain", "stretch"] as const) {
    const tall = await make({ format: "mp4", width: 180, height: 320, fit });
    assert.deepEqual((await media.probe(tall)).video!.height, 320);
    near(spot(tall, 90, 5), fit === "contain" ? [0, 0, 0] : spot(tall, 90, 160).slice(0, 3));
  }
  const turned = await media.probe(await make({ format: "png", rotate: 90 }));
  assert.deepEqual([turned.video!.width, turned.video!.height], [180, 320]);
  near(spot(await make({ format: "png", flip: "horizontal" }), 10, 90), [0, 255, 0]);
  near(spot(await make({ format: "png", crop: { x: 0.5, y: 0, width: 0.5, height: 1 } }), 5, 5), [0, 255, 0]);
});

test("every colour and look setting is accepted, alone and together", needsFfmpeg, async () => {
  const all = { brightness: 0.2, contrast: 0.3, saturation: 1.4, gamma: 1.2, temperature: 4000, hue: 10, blur: 0.2, sharpen: 0.4, grain: 0.3, vignette: 0.5, denoise: 0.4, steady: true, fadeIn: 0.3, fadeOut: 0.3, frameRate: 12 };
  for (const [name, value] of Object.entries(all)) await make({ format: "jpg", [name]: value });
  await make({ format: "mp4", ...all });
  near(spot(await make({ format: "png", negative: true }), 10, 90), [0, 255, 255]);
  const grey = spot(await make({ format: "png", saturation: 0 }), 10, 90);
  assert.ok(Math.max(...grey.slice(0, 3)) - Math.min(...grey.slice(0, 3)) < 12, `${grey}`);
  const look = at("swap look.cube");
  fs.writeFileSync(look, `LUT_3D_SIZE 2\n${[0, 1].flatMap((b) => [0, 1].flatMap((g) => [0, 1].map((r) => `${b} ${g} ${r}`))).join("\n")}\n`);
  near(spot(await make({ format: "png" }, source(), { look }), 10, 90), [0, 0, 255]);
});

test("areas change only their part of the picture", needsFfmpeg, async () => {
  for (const effect of ["blur", "pixelate", "negative", "gray", "darken", "brighten", "glass", "cover"] as const) await make({ format: "mp4", areas: [{ x: 0.1, y: 0.1, width: 0.4, height: 0.5, shape: "ellipse", softEdge: 0.3, effect, amount: 0.7 }] });
  const box = await make({ format: "png", areas: [{ x: 0, y: 0, width: 0.25, height: 1, effect: "cover" }] });
  near(spot(box, 20, 90), [0, 0, 0]);
  near(spot(box, 120, 90), [255, 0, 0]);
  const outside = await make({ format: "png", areas: [{ x: 0, y: 0, width: 0.25, height: 1, outside: true, effect: "negative" }] });
  near(spot(outside, 20, 90), [255, 0, 0]);
  near(spot(outside, 120, 90), [0, 255, 255]);
  const timed = await make({ format: "mov", areas: [{ x: 0, y: 0, width: 1, height: 1, effect: "cover", from: 1 }] });
  near(spot(timed, 20, 90, 0.4), [255, 0, 0]);
  near(spot(timed, 20, 90, 1.5), [0, 0, 0]);
  assert.ok(Math.abs((await media.probe(timed)).durationSeconds! - 2) < 0.1, "the mask does not lengthen or shorten the video");
});

test("green screen leaves a hole, and formats without transparency refuse", needsFfmpeg, async () => {
  const key = { colour: "#00ff00", tolerance: 0.4 };
  for (const format of ["png", "mov"] as const) {
    const out = await make({ format, removeColour: key });
    assert.ok(spot(out, 250, 90)[3]! < 30, `${format}: green is gone`);
    assert.ok(spot(out, 20, 90)[3]! > 225, `${format}: red stays`);
  }
  await make({ format: "webm", removeColour: key });
  await make({ format: "gif", removeColour: key });
  await assert.rejects(make({ format: "mp4", removeColour: key }), /transparency/);
});

test("every sound setting works, and another sound can be laid under", needsFfmpeg, async () => {
  const all = { volumeDb: -3, bassDb: 4, midDb: -2, trebleDb: 3, pitch: 5, room: 0.5, echo: 0.4, compress: 0.5, reduceNoise: 0.4, keepAboveHz: 300, keepBelowHz: 3400, level: true };
  for (const [name, value] of Object.entries(all)) {
    const info = await media.probe(await make({ format: "wav", sound: { [name]: value } }));
    assert.ok(Math.abs(info.durationSeconds! - 2) < (name === "room" || name === "echo" ? 1.2 : 0.1), `${name}: ${info.durationSeconds}`);
  }
  await make({ format: "mp4", sound: all });
  assert.equal((await media.probe(await make({ format: "mp4", sound: { mute: true } }))).hasAudio, false);
  const sound = at("under.wav");
  fs.writeFileSync(sound, synthesise({ kind: "noise", seconds: 1 }));
  for (const replace of [false, true]) {
    const info = await media.probe(await make({ format: "mp4", addSound: { ref: "x", replace } }, source(), { sound }));
    assert.ok(info.hasAudio && Math.abs(info.durationSeconds! - 2) < 0.1, `${info.durationSeconds}`);
  }
});

test("a still picture becomes a video, and impossible requests say why", needsFfmpeg, async () => {
  const still = await make({ format: "png" });
  const info = await media.probe(await make({ format: "mp4", stillSeconds: 2 }, still));
  assert.ok(Math.abs(info.durationSeconds! - 2) < 0.1, `${info.durationSeconds}`);
  await assert.rejects(make({ format: "mp4" }, still), /still picture/);
  await assert.rejects(make({ format: "mp3" }, still), /no sound/);
  await assert.rejects(make({ format: "mp4", from: 5 }), /empty/);
  await assert.rejects(make({ format: "png", crop: { x: 0.8, y: 0, width: 0.5, height: 1 } }), /inside the picture/);
});

test("a sound can be looked at", needsFfmpeg, async () => {
  const { picture, lufs, peakDb } = await media.hear(source(), { from: 0, to: 2 });
  assert.ok(sniffMedia(picture)?.media === "image");
  assert.ok(lufs !== null && lufs > -40 && lufs < 0 && peakDb !== null && peakDb < 1, `${lufs} ${peakDb}`);
});

test("every made sound is a WAV that can be heard and does not clip", () => {
  for (const kind of SOUND_KINDS) {
    const wav = synthesise({ kind, seconds: 1, notes: [{ pitch: 69, at: 0, seconds: 0.5 }] });
    assert.equal(wav.toString("latin1", 0, 4) + wav.toString("latin1", 8, 12), "RIFFWAVE");
    let peak = 0;
    for (let i = 44; i + 1 < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
    assert.ok(peak > 3000 && peak < 32767, `${kind}: ${peak}`);
  }
  assert.ok(synthesise({ kind: "rain", seconds: 1 }).equals(synthesise({ kind: "rain", seconds: 1 })));
});

test("tempo is found in steady beats, and not in silence", () => {
  const levels = new Float32Array(50 * 20).fill(-60);
  for (let i = 0; i < levels.length; i += 25) levels[i] = -6; // every half second
  const found = beatsPerMinute(levels);
  assert.ok(found !== null && Math.abs(found - 120) < 4, `${found}`);
  assert.equal(beatsPerMinute(new Float32Array(1000).fill(-60)), null);
});

test("documents can be read back", () => {
  const word = readDocument(wordDocument("# Title\n\nمرحبا <b> & more\n\n- one"))!;
  assert.match(word.text, /Title[\s\S]*مرحبا <b> & more[\s\S]*one/);
  const rows = readCsv('a,"b, ""c""",1\r\nد,=1+1,2\n');
  assert.deepEqual(rows, [["a", 'b, "c"', "1"], ["د", "=1+1", "2"]]);
  const sheet = spreadsheet(rows);
  const text = readDocument(sheet)!.text;
  for (const part of ["b, \"c\"", "د", "=1+1"]) assert.ok(text.includes(part), part);
  const zip = readZip(writeZip([{ name: "a/b.txt", data: Buffer.from("hello") }]))!;
  assert.equal(zip.read("a/b.txt")!.toString(), "hello");
  assert.equal(zip.read("a/b.txt", 2), null, "larger than allowed");
  assert.equal(readDocument(Buffer.from("plain")), null);
  assert.equal(asText(Buffer.from("مرحبا")), "مرحبا");
  assert.equal(asText(Buffer.from([0, 1, 2, 3, 0, 0, 0])), null);
});

test("a PDF's pages are seen as pictures, and a broken one is refused", { skip: process.platform === "win32" ? false : "uses Windows' own PDF reader" }, async () => {
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R 3 0 R]/Count 2>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Contents 4 0 R/Resources<<>>>>", "<</Length 27>>stream\n1 0 0 rg 0 0 100 100 re f  \nendstream"];
  let pdf = "%PDF-1.4\n";
  const places = objects.map((object, i) => {
    const place = pdf.length;
    pdf += `${i + 1} 0 obj${object}endobj\n`;
    return place;
  });
  const table = pdf.length;
  pdf += `xref\n0 5\n0000000000 65535 f \n${places.map((place) => `${String(place).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 5/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`;
  fs.writeFileSync(at("a b.pdf"), pdf);
  const seen = (await pdfPages(at("a b.pdf"), [2, 7]))!;
  assert.deepEqual([seen.count, seen.pages.map((page) => page.page)], [2, [2]]);
  assert.equal(sniffMedia(seen.pages[0]!.png)?.ext, "png");
  fs.writeFileSync(at("bad.pdf"), "%PDF-1.4 nothing");
  assert.equal(await pdfPages(at("bad.pdf"), [1]), null);
});

test("only links the person wrote, and only to the public internet", async () => {
  assert.deepEqual(findLinks(["see https://example.com/a?b=1, and http://x.y (https://example.org/c)."]), ["https://example.com/a?b=1", "https://example.org/c"]);
  for (const bad of ["127.0.0.1", "10.1.1.1", "192.168.1.1", "169.254.169.254", "::1", "fe80::1", "::ffff:127.0.0.1", "0.0.0.0", "100.64.0.1", "2002:7f00:1::"]) assert.equal(isPublic(bad), false, bad);
  for (const good of ["93.184.216.34", "2606:2800:220:1::1"]) assert.equal(isPublic(good), true, good);
  for (const bad of ["http://example.com", "file:///c:/x", "https://user:pw@example.com", "nonsense"]) assert.throws(() => checkLink(bad), Error, bad);
  await assert.rejects(fetchLink("https://inside.example/x", at("x"), { maxBytes: 10, lookup: async () => [{ address: "192.168.0.5", family: 4 }] }));
  await assert.rejects(fetchLink("https://127.0.0.1:47600/", at("x"), { maxBytes: 10 }));
  assert.equal(fs.existsSync(at("x")), false);
});

test("a page is reduced to its words", () => {
  const page = pageText("<html><head><title>A &amp; B</title><style>x{}</style></head><body><script>bad()</script><p>One</p><p>Two&nbsp;three</p></body></html>");
  assert.equal(page.title, "A & B");
  assert.match(page.text, /One\s+Two\s+three/);
  assert.doesNotMatch(page.text, /bad|x\{/);
  assert.deepEqual(readCommons({}), { results: [], dropped: 0 });
});
