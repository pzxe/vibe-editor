// The texts Vibe Editor put in Premiere: their files, and what each was made with, so that a
// change ("make it bigger") keeps everything else.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { TEXT_MOVES, TextStyleSchema } from "@vibe/protocol";
import type { TextMove, TextStyle } from "@vibe/protocol";
import { z } from "zod";
import { createFonts } from "./fonts.ts";
import type { Fonts } from "./fonts.ts";
import { buildTextTemplate, findBasicTitle, isRightToLeft, TextProblem, wrap } from "./template.ts";

const RecordSchema = z.object({ name: z.string(), text: z.string(), style: TextStyleSchema, enter: z.enum(TEXT_MOVES), exit: z.enum(TEXT_MOVES) });
export type TextRecord = z.infer<typeof RecordSchema>;
const KEEP = 3000;

export interface Texts {
  fonts: Fonts;
  /** Writes the file of a text. Throws TextProblem with a reason a person can read. */
  make(input: { text: string; style: TextStyle; seconds: number; width: number; height: number; enter: TextMove; exit: TextMove; appFolder?: string | undefined }): { file: string; name: string; style: TextStyle };
  /** What a clip of that name was made with. */
  byName(name: string): TextRecord | null;
}

/** Fonts Windows brings, boldest choice first; all of them have Arabic letters. */
const DEFAULT_FONTS = ["SegoeUI-Bold", "Tahoma-Bold", "Arial-BoldMT"];

export function createTexts(options: { dataDir: string; fonts?: Fonts; basicTitle?: (appFolder: string | undefined) => string | null }): Texts {
  const folder = path.join(options.dataDir, "texts");
  const index = path.join(folder, "texts.json");
  const fonts = options.fonts ?? createFonts();
  const find = options.basicTitle ?? ((appFolder) => findBasicTitle(appFolder));
  let records: TextRecord[] = [];
  try {
    records = z.array(RecordSchema).parse(JSON.parse(fs.readFileSync(index, "utf8")));
  } catch {
    /* none yet */
  }
  return {
    fonts,
    byName: (name) => records.find((record) => record.name === name) ?? null,
    make({ text, style, seconds, width, height, enter, exit, appFolder }) {
      const basic = find(appFolder);
      if (!basic) throw new TextProblem("Premiere's own \"Basic Title\" template was not found on this computer, and text is made from it. It is in Premiere's Graphics Templates; if it was deleted there, it has to be put back.");
      let font = style.font ? fonts.find(style.font) : null;
      if (style.font && !font) throw new TextProblem(`The font "${style.font}" is not installed on this computer. fonts_list shows the ones that are.`);
      font ??= DEFAULT_FONTS.map((name) => fonts.find(name)).find((one) => one !== null) ?? fonts.list()[0] ?? null;
      if (!font) throw new TextProblem("No font was found on this computer.");
      if (style.font && isRightToLeft(text) && !font.arabic && /[\u0600-\u08ff]/.test(text)) throw new TextProblem(`The font "${font.name}" has no Arabic letters. fonts_list with arabic true shows the ones that do.`);
      const size = style.size ?? Math.round(Math.min(width, height) * 0.09);
      const full = { ...style, font: font.postscript, size, color: style.color ?? "#ffffff", align: style.align ?? "center", shadow: style.shadow ?? !style.background, position: style.position ?? [0.5, 0.5] } satisfies TextStyle;
      const words = wrap(text, size, width);
      // The clip's name is how the text is found again, so no two are the same.
      const short = text.replace(/\s+/g, " ").trim().slice(0, 40) || "Text";
      let name = short;
      for (let n = 2; records.some((record) => record.name === name); n++) name = `${short} (${n})`;
      fs.mkdirSync(folder, { recursive: true });
      const file = path.join(folder, `${crypto.randomUUID().slice(0, 8)}.mogrt`);
      fs.writeFileSync(file, buildTextTemplate(fs.readFileSync(basic), { text: words, font: font.postscript, style: full, width, height, seconds, title: name }));
      records = [...records, { name, text, style: full, enter, exit }].slice(-KEEP);
      fs.writeFileSync(`${index}.new`, JSON.stringify(records));
      fs.renameSync(`${index}.new`, index);
      return { file, name, style: full };
    },
  };
}
