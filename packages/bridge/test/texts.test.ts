// Real Premiere text, made from a stand-in for the Basic Title template. Adobe's own file is not in
// this repository; with VIBE_BASIC_TITLE set to one, the same checks run on it.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import zlib from "node:zlib";
import { OperationSchema, textKeys } from "@vibe/protocol";
import { readZip, writeZip } from "../src/files/zip.ts";
import type { Fonts } from "../src/texts/fonts.ts";
import { createFonts } from "../src/texts/fonts.ts";
import { createTexts } from "../src/texts/store.ts";
import { colourRuns, readSourceText, wrap } from "../src/texts/template.ts";

const UID = "d1ef890b-17e0-4591-8ff7-15db85760690";
function basicTitle(): Buffer {
  if (process.env.VIBE_BASIC_TITLE) return fs.readFileSync(process.env.VIBE_BASIC_TITLE);
  const json = Buffer.from(JSON.stringify({ mTextParam: { mAlignment: 2, mRTL: false, mShadowVisible: false, mStyleSheet: { mFontName: { mParamValues: [[0, "X"]] }, mText: "Your Title Here" } }, mVersion: 1 }), "utf16le");
  const length = Buffer.alloc(8);
  length.writeUInt32LE(json.length, 0);
  const xml = `<PremiereData><Sequence ObjectUID="${UID}"/><Ref ObjectURef="${UID}"/><End>100</End><OriginalDuration>100</OriginalDuration><FrameRect>0,0,1920,1080</FrameRect><InstanceName>Your Title Here</InstanceName>
<InPoint>914450328792000</InPoint>
<OutPoint>915711084288000</OutPoint>
<Name>Source Text</Name><StartKeyframeValue Encoding="base64" BinaryHash="old">${Buffer.concat([length, json]).toString("base64")}
</StartKeyframeValue><Name>Position</Name><StartKeyframe>-91445760000000000,0.5,0.527,0,0</StartKeyframe></PremiereData>`;
  const project = writeZip([{ name: "a.prproj", data: zlib.gzipSync(xml) }]);
  const definition = { capsuleID: "c", capsuleName: "Basic Title", capsuleNameLocalized: { strDB: [{ localeString: "en_US", str: "Basic Title" }] }, clientControls: [{ type: 6, value: { strDB: [{ localeString: "en_US", str: "Your Title Here" }] } }], sourceInfoLocalized: { en_US: { id: UID, duration: { scale: 12000, value: 59059 }, framesize: { size: { x: 1920, y: 1080 } } } }, usedFontsLocalized: { en_US: ["X"] } };
  return writeZip([{ name: "definition.json", data: Buffer.from(JSON.stringify(definition)) }, { name: "project.prgraphic", data: project }, { name: "project_ja_JP.prgraphic", data: project }, { name: "thumb.mp4", data: Buffer.alloc(10) }]);
}

const FONTS = [
  { postscript: "SegoeUI-Bold", name: "Segoe UI Bold", family: "Segoe UI", arabic: true },
  { postscript: "Georgia", name: "Georgia", family: "Georgia", arabic: false },
];
const fonts: Fonts = { list: () => FONTS, find: (name) => FONTS.find((font) => font.name === name || font.postscript === name) ?? null };

function world(t: { after(fn: () => void): void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-texts-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const template = path.join(dir, "Basic Title.mogrt");
  fs.writeFileSync(template, basicTitle());
  return { dir, texts: createTexts({ dataDir: dir, fonts, basicTitle: () => template }) };
}
function open(file: string) {
  const zip = readZip(fs.readFileSync(file))!;
  const inner = readZip(zip.read("project.prgraphic")!)!;
  const xml = zlib.gunzipSync(inner.read(inner.names[0]!)!).toString("utf8");
  const source = readSourceText(/<Name>Source Text<\/Name>[\s\S]*?<StartKeyframeValue[^>]*>([^<]+)/.exec(xml)![1]!);
  return { zip, xml, text: source.mTextParam, sheet: source.mTextParam.mStyleSheet as Record<string, { mParamValues: unknown[][] }>, about: JSON.parse(zip.read("definition.json")!.toString("utf8")) };
}

test("the words, font, colour, size, length and picture size are written into the copy, under new ids", (t) => {
  const { texts } = world(t);
  const made = texts.make({ text: "Big <news> & more", style: { font: "Georgia", size: 120, color: "#ffcc00", position: [0.5, 0.25], stroke: { color: "#000000", width: 4 } }, seconds: 2.5, width: 1080, height: 1920, enter: "pop", exit: "none" });
  const { zip, xml, sheet, text, about } = open(made.file);
  assert.equal(sheet.mText, wrap("Big <news> & more", 120, 1080).replaceAll("\n", "\r"));
  assert.deepEqual(sheet.mFontName!.mParamValues, [[0, "Georgia"]]);
  assert.deepEqual(sheet.mFontSize!.mParamValues, [[0, 120]]);
  assert.deepEqual(sheet.mFillColor!.mParamValues, [[0, 0xffcc00]]);
  assert.deepEqual(sheet.mStrokeVisible!.mParamValues, [[0, true]]);
  assert.equal(text.mRTL, false);
  assert.match(xml, /<FrameRect>0,0,1080,1920<\/FrameRect>/);
  assert.match(xml, /<InstanceName>Big &lt;news&gt; &amp; more</);
  assert.equal(xml.includes(UID), false);
  const [, from, to] = /<InPoint>(\d{12,})<\/InPoint>\s*<OutPoint>(\d+)</.exec(xml)!;
  assert.equal(BigInt(to!) - BigInt(from!), 635040000000n);
  const info = about.sourceInfoLocalized.en_US;
  assert.ok(xml.includes(`ObjectUID="${info.id}"`), "the description still names the sequence inside");
  assert.deepEqual([info.duration.value / info.duration.scale, info.framesize.size], [2.5, { x: 1080, y: 1920 }]);
  assert.equal(zip.names.some((name) => name.endsWith(".mp4")), false);
  assert.deepEqual(zip.read("project_ja_JP.prgraphic"), zip.read("project.prgraphic"));
});

test("single words get another colour, counted in words or letters", () => {
  assert.deepEqual(colourRuns("one two three", "#ffffff", [{ from: 1, to: 2, color: "#ff0000" }]), [[0, 0xffffff], [4, 0xff0000], [7, 0xffffff]]);
  assert.deepEqual(colourRuns("أهلًا\nبكم", "#ffffff", [{ from: 1, to: 2, color: "#ff0000" }]), [[0, 0xffffff], [6, 0xff0000]], "across a line break");
  assert.deepEqual(colourRuns("今日は", "#ffffff", [{ from: 0, to: 2, color: "#ff0000", by: "letters" }]), [[0, 0xff0000], [2, 0xffffff]]);
  assert.deepEqual(colourRuns("one", "#ffffff", [{ from: 5, to: 9, color: "#ff0000" }]), [[0, 0xffffff]], "a word that is not there changes nothing");
});

test("Arabic is marked right to left, gets a font that has it, and refuses one that does not", (t) => {
  const { texts } = world(t);
  const made = texts.make({ text: "أهلًا وسهلًا", style: {}, seconds: 3, width: 1920, height: 1080, enter: "none", exit: "none" });
  const { text, sheet } = open(made.file);
  assert.equal(text.mRTL, true);
  assert.equal(sheet.mText, "أهلًا وسهلًا");
  assert.equal(made.style.font, "SegoeUI-Bold");
  assert.throws(() => texts.make({ text: "أهلًا", style: { font: "Georgia" }, seconds: 3, width: 1920, height: 1080, enter: "none", exit: "none" }), /no Arabic letters/);
  assert.throws(() => texts.make({ text: "Hi", style: { font: "Nope" }, seconds: 3, width: 1920, height: 1080, enter: "none", exit: "none" }), /not installed/);
});

test("each text has a name of its own, and what it was made with is remembered", (t) => {
  const { dir, texts } = world(t);
  const make = () => texts.make({ text: "Hello", style: { size: 50 }, seconds: 1, width: 1920, height: 1080, enter: "fade", exit: "none" });
  assert.deepEqual([make().name, make().name], ["Hello", "Hello (2)"]);
  const later = createTexts({ dataDir: dir, fonts, basicTitle: () => null });
  assert.equal(later.byName("Hello (2)")?.style.size, 50);
  assert.equal(later.byName("Hello (2)")?.enter, "fade");
  assert.equal(later.byName("Holiday.mp4"), null);
  assert.throws(() => later.make({ text: "x", style: {}, seconds: 1, width: 1920, height: 1080, enter: "none", exit: "none" }), /Basic Title/);
});

test("the moves start and end inside the clip, and a pop grows around the text", () => {
  for (const enter of ["fade", "pop", "zoom", "slideUp", "slideLeft"] as const) {
    for (const { keys } of textKeys(enter, "fade", 0.4, [0.5, 0.8])) {
      assert.ok(keys.every((key, i) => key.time >= 0 && key.time <= 0.4 && (i === 0 || key.time >= keys[i - 1]!.time)));
    }
  }
  const pop = textKeys("pop", "none", 3, [0.5, 0.8]);
  assert.deepEqual(pop.filter((one) => one.effect === "motion" && one.param !== 1).map((one) => [one.param, one.keys[0]!.value]), [[5, [0.5, 0.8]], [0, [0.5, 0.8]]]);
  assert.deepEqual(textKeys("none", "none", 3), []);
  assert.equal(OperationSchema.safeParse({ type: "text.place", text: "x", trackIndex: 1, start: 0, duration: 2, style: { color: "red" } }).success, false);
});

test("fonts are read from the files of this computer", { skip: process.platform !== "win32" }, () => {
  const here = createFonts();
  assert.equal(here.find("Arial Bold")?.postscript, "Arial-BoldMT");
  assert.equal(here.find("arial")?.postscript, "ArialMT");
  assert.equal(here.find("Arial")?.arabic, true);
  assert.equal(here.find("no such font"), null);
});
