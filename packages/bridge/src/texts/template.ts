// Real Premiere text. Premiere gives scripts no way to make a text layer, but it places motion
// graphics templates, and each Premiere brings a plain one made of a single text layer ("Basic
// Title"). This takes that file from the person's own Premiere, writes the wanted words, font,
// colours and place into a copy, and the panel places the copy. What lands on the timeline is an
// ordinary text graphic: the words, font and everything else stay editable in Premiere.
//
// Adobe's file is read on the person's computer; it is never shipped with Vibe Editor.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import type { TextStyle } from "@vibe/protocol";
import { readZip, writeZip } from "../files/zip.ts";

export class TextProblem extends Error {}

const NAME = "Basic Title.mogrt";
const TICKS = 254_016_000_000;

/** Where Premiere keeps the template: in the person's templates, and beside the program. */
export function findBasicTitle(appFolder: string | undefined, appData = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming")): string | null {
  const places = [path.join(appData, "Adobe", "Common", "Motion Graphics Templates", NAME), ...(appFolder ? [path.join(appFolder, "Essential Graphics", NAME)] : [])];
  return places.find((file) => fs.existsSync(file)) ?? null;
}

/** Arabic, Hebrew, Persian, Urdu and their presentation forms. */
export const isRightToLeft = (text: string) => /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.test(text);

const colour = (hex: string) => parseInt(hex.slice(1), 16);
const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!).replace(/[\u0000-\u001f]/g, " ");

/** The value of a "Source Text": eight bytes of length, then JSON in UTF-16. */
export function readSourceText(value: string): { mTextParam: Record<string, unknown> & { mStyleSheet: Record<string, unknown> } } {
  const bytes = Buffer.from(value, "base64");
  if (bytes.length < 10 || bytes.readUInt32LE(0) !== bytes.length - 8) throw new TextProblem("The text in the template is stored in a way that is not known.");
  return JSON.parse(bytes.toString("utf16le", 8));
}
function writeSourceText(value: unknown): string {
  const json = Buffer.from(JSON.stringify(value), "utf16le");
  const length = Buffer.alloc(8);
  length.writeUInt32LE(json.length, 0);
  return Buffer.concat([length, json]).toString("base64");
}

/** Breaks a long line between words, so that the text stays inside the picture. Lines the person asked for are kept. */
export function wrap(text: string, size: number, width: number): string {
  const fits = Math.max(4, Math.floor((width * 0.9) / (size * 0.52)));
  return text
    .split("\n")
    .flatMap((line) => {
      const lines: string[] = [""];
      for (const word of line.split(" ")) {
        const last = lines.length - 1;
        if (lines[last] !== "" && lines[last]!.length + 1 + word.length > fits) lines.push(word);
        else lines[last] = lines[last] === "" ? word : `${lines[last]} ${word}`;
      }
      return lines;
    })
    .join("\n");
}

/** Where each colour starts in the text, the way Premiere stores it: [first letter, colour] in order. */
export function colourRuns(text: string, base: string, marks: TextStyle["marks"] = []): Array<[number, number]> {
  const words = [...text.matchAll(/\S+/g)].map((found) => [found.index, found.index + found[0].length] as const);
  const letters = new Array<number>(text.length).fill(colour(base));
  for (const mark of marks) {
    const inside = words.slice(mark.from, mark.to);
    const [from, to] = mark.by === "letters" ? [mark.from, mark.to] : [inside[0]?.[0] ?? 0, inside.at(-1)?.[1] ?? 0];
    letters.fill(colour(mark.color), from, Math.max(from, to));
  }
  return letters.flatMap((one, i) => (i === 0 || one !== letters[i - 1] ? [[i, one] as [number, number]] : []));
}

export interface TextJob {
  text: string;
  /** PostScript name */
  font: string;
  style: Required<Pick<TextStyle, "size" | "color" | "align" | "shadow" | "position">> & TextStyle;
  width: number;
  height: number;
  seconds: number;
  title: string;
}

function rewrite(xml: string, job: TextJob, ids: Map<string, string>): string {
  const must = (pattern: RegExp, by: (...found: string[]) => string) => {
    let hits = 0;
    xml = xml.replace(pattern, (...found) => (hits++, by(...(found as string[]))));
    if (hits === 0) throw new TextProblem("The Basic Title template of this Premiere is built in a way that is not known.");
  };
  const { style } = job;
  const lines = job.text.split("\n");
  // Premiere reuses what it already has under the same id, so nothing may keep an id of the original.
  for (const [, id] of xml.matchAll(/ObjectUID="([0-9a-f-]{36})"/g)) if (!ids.has(id!)) ids.set(id!, crypto.randomUUID());
  xml = xml.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => ids.get(id) ?? id);

  must(/(<Name>Source Text<\/Name>[\s\S]*?<StartKeyframeValue Encoding="base64" BinaryHash=")[^"]*(">)([^<]+)/, (_, before, middle, value) => {
    const source = readSourceText(value!);
    const param = source.mTextParam;
    const sheet = param.mStyleSheet;
    const all = (one: unknown) => ({ mParamValues: [[0, one]] });
    sheet.mText = lines.join("\r");
    sheet.mFontName = all(job.font);
    sheet.mFontSize = all(style.size);
    sheet.mFillColor = { mParamValues: colourRuns(job.text, style.color, style.marks) };
    if (style.tracking !== undefined) sheet.mTracking = all(style.tracking);
    if (style.stroke) {
      sheet.mStrokeVisible = all(true);
      sheet.mStrokeColor = all(colour(style.stroke.color));
      sheet.mStrokeWidth = all(style.stroke.width);
    }
    param.mAlignment = { left: 0, right: 1, center: 2 }[style.align];
    param.mRTL = isRightToLeft(job.text);
    Object.assign(param, { mShadowVisible: style.shadow, mShadowColor: 0, mShadowOpacity: 70, mShadowAngle: 135, mShadowOffset: Math.round(style.size * 0.05), mShadowBlur: Math.round(style.size * 0.12) });
    if (style.background) Object.assign(param, { mBackFillVisible: true, mBackFillColor: colour(style.background), mBackFillOpacity: 100, mBackFillSize: Math.round(style.size * 0.25) });
    return `${before}${crypto.randomUUID()}${middle}${writeSourceText(source)}`;
  });
  // The place asked for is the middle of the text; Premiere wants the foot of its first line.
  const foot = style.position[1] + ((0.35 - ((lines.length - 1) / 2) * 1.2) * style.size) / job.height;
  must(/(<Name>Position<\/Name>[\s\S]*?<StartKeyframe>-?\d+),[-\d.]+,[-\d.]+/, (_, before) => `${before},${style.position[0]},${Math.round(foot * 1e6) / 1e6}`);
  must(/<FrameRect>0,0,\d+,\d+<\/FrameRect>/g, () => `<FrameRect>0,0,${job.width},${job.height}</FrameRect>`);
  must(/<InstanceName>[^<]*<\/InstanceName>/g, () => `<InstanceName>${escape(job.title)}</InstanceName>`);

  const length = Math.round(job.seconds * TICKS);
  const was = /<OriginalDuration>(\d+)<\/OriginalDuration>/.exec(xml)?.[1];
  if (was) xml = xml.replaceAll(`<End>${was}</End>`, `<End>${length}</End>`).replaceAll(`<OriginalDuration>${was}</OriginalDuration>`, `<OriginalDuration>${length}</OriginalDuration>`);
  return xml.replace(/<InPoint>(\d{12,})<\/InPoint>(\s*)<OutPoint>\d+<\/OutPoint>/g, (_, from: string, gap: string) => `<InPoint>${from}</InPoint>${gap}<OutPoint>${BigInt(from) + BigInt(length)}</OutPoint>`);
}

/** A copy of the Basic Title template with the wanted text in it. */
export function buildTextTemplate(basicTitle: Buffer, job: TextJob): Buffer {
  const original = readZip(basicTitle);
  const graphic = original?.read("project.prgraphic");
  const definition = original?.read("definition.json");
  const inner = graphic ? readZip(graphic) : null;
  const packed = inner?.read(inner.names[0] ?? "");
  if (!original || !inner || !packed || !definition) throw new TextProblem("The Basic Title template of this Premiere could not be read.");
  const zipped = packed[0] === 0x1f && packed[1] === 0x8b;
  const ids = new Map<string, string>();
  const xml = Buffer.from(rewrite((zipped ? zlib.gunzipSync(packed, { maxOutputLength: 20_000_000 }) : packed).toString("utf8"), job, ids), "utf8");
  const project = writeZip([{ name: inner.names[0]!, data: zipped ? zlib.gzipSync(xml) : xml }]);

  const about = JSON.parse(definition.toString("utf8"), (_, value) => (typeof value === "string" ? (ids.get(value) ?? value) : value)) as {
    capsuleID: string;
    capsuleName: string;
    capsuleNameLocalized: { strDB: Array<{ str: string }> };
    clientControls: Array<{ type: number; value: { strDB: Array<{ str: string }> } }>;
    sourceInfoLocalized: Record<string, { duration?: { scale: number; value: number }; framesize?: { size: { x: number; y: number } } }>;
    usedFontsLocalized: Record<string, string[]>;
  };
  about.capsuleID = crypto.randomUUID();
  about.capsuleName = job.title;
  for (const one of about.capsuleNameLocalized.strDB) one.str = job.title;
  for (const control of about.clientControls) if (control.type === 6) for (const one of control.value.strDB) one.str = job.text;
  for (const info of Object.values(about.sourceInfoLocalized)) {
    if (info.duration) info.duration.value = Math.round(job.seconds * info.duration.scale);
    if (info.framesize) info.framesize.size = { x: job.width, y: job.height };
  }
  for (const language of Object.keys(about.usedFontsLocalized)) about.usedFontsLocalized[language] = [job.font];

  // Premiere picks the project of its own language, so each of them gets the same text.
  const picture = original.read("thumb.png");
  return writeZip([
    { name: "definition.json", data: Buffer.from(JSON.stringify(about), "utf8") },
    ...original.names.filter((name) => /^project[^/]*\.prgraphic$/.test(name)).map((name) => ({ name, data: project })),
    ...(picture ? [{ name: "thumb.png", data: picture }] : []),
  ]);
}
