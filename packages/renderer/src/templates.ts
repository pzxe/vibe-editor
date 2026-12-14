// The built-in graphics: what each one is for and the settings it takes.
// The page that draws each one is templates/<id>.html at the top of the repository.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// From source: the repository's templates folder. Installed: the one beside the program (VIBE_RESOURCES).
const TEMPLATE_DIR = process.env.VIBE_RESOURCES?.trim() ? path.resolve(process.env.VIBE_RESOURCES.trim(), "templates") : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "templates");

const color = z.string().regex(/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, "a colour is written #rrggbb or #rrggbbaa");
const position = z.enum(["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"]);
const scale = z.number().min(0.3).max(4).default(1).describe("Size, where 1 suits a typical overlay.");
const time = z.number().finite().nonnegative();
const text = (max: number) => z.string().min(1).max(max);

const look = {
  color: color.default("#ffffff").describe("Text colour."),
  accent: color.default("#ffcc33").describe("Highlight colour."),
  scale,
};
const panel = color.default("#101418cc").describe("Colour of the panel behind the text; the last two digits are its opacity.");

export interface Template {
  id: string;
  title: string;
  /** one short line for the person, in the Tools view */
  summary: string;
  /** what the model is told */
  description: string;
  params: z.ZodObject;
  /**
   * Moves the times inside validated settings by `by` seconds, and returns every time found
   * (after the move), so the caller can check they fall inside the graphic.
   */
  shift(params: any, by: number): number[];
  /** its content happens at set moments, so it only fits the start it was made for */
  timed?: true;
  /** it covers the whole picture with soft colour or grain (see RenderJob.soft) */
  soft?: true;
  /** its `pictures` setting names attached or library pictures; the bridge puts the pictures themselves there */
  pictures?: true;
  /** something the person should know about these settings, or null */
  caution?(params: any): string | null;
}

/** For settings that are a plain list of moments. */
const shiftList =
  (key: string) =>
  (p: any, by: number): number[] =>
    (p[key] = p[key].map((t: number) => t + by).sort((a: number, b: number) => a - b));
const unit = z.number().min(0).max(1);
const moments = z.array(time).max(200);

/** More than three flashes inside any one second is what broadcast rules treat as a risk. */
function tooManyFlashes(at: number[]): boolean {
  const sorted = [...at].sort((a, b) => a - b);
  return sorted.some((t, i) => i >= 3 && t - sorted[i - 3]! < 1);
}
const FLASH_CAUTION = "This flashes more than three times in one second. That can trigger seizures in people with photosensitive epilepsy, and broadcasters refuse it. Tell the person this, and offer fewer or weaker flashes.";

export const TEMPLATES: Template[] = [
  {
    id: "counter",
    title: "Counter",
    summary: "A number that counts down or up as things happen.",
    timed: true,
    description: "A number in a small panel, with an optional label, that changes by a fixed step at each of a list of moments. For counting things down or up as they happen. Can end with a burst of blocks.",
    params: z.object({
      label: z.string().max(40).optional().describe('Words beside the number, such as "Carrots left".'),
      from: z.number().int().min(-99_999).max(99_999).describe("The number shown before the first event."),
      step: z.number().int().min(-1000).max(1000).default(-1).describe("How much the number changes at each event. -1 counts down."),
      eventsAt: z.array(time).max(500).describe("The moments the number changes. Each lands on an exact frame."),
      burst: z.boolean().default(false).describe("Throw out a burst of blocks at the last event."),
      position: position.default("top-right"),
      background: panel,
      ...look,
    }),
    shift: (p, by) => (p.eventsAt = p.eventsAt.map((t: number) => t + by).sort((a: number, b: number) => a - b)),
  },
  {
    id: "title",
    title: "Title",
    summary: "Large words with a second line, animated in and out.",
    description: "Large text with an optional second line under an accent bar, animated in and out.",
    params: z.object({
      text: text(120).describe("The title. A line break is allowed."),
      subtitle: z.string().max(160).optional(),
      style: z.enum(["fade", "slide", "pop", "type"]).default("slide").describe("How it arrives. type writes it letter by letter."),
      position: position.default("center"),
      ...look,
    }),
    shift: () => [],
  },
  {
    id: "lower-third",
    title: "Lower third",
    summary: "A name and a role in a lower corner.",
    description: "A name with an optional line under it (a role, a place), beside a coloured bar, in a lower corner.",
    params: z.object({
      name: text(60),
      role: z.string().max(80).optional(),
      side: z.enum(["left", "right"]).default("left"),
      background: panel,
      ...look,
    }),
    shift: () => [],
  },
  {
    id: "caption",
    title: "Captions",
    summary: "Subtitles or notes, each shown for its own moment.",
    timed: true,
    description: "Lines of text shown one at a time, each for its own stretch of time. For subtitles made from a transcript, or on-screen notes.",
    params: z.object({
      lines: z.array(z.object({ text: text(200), from: time, to: time, words: z.array(z.object({ at: time, text: text(80) })).max(60).optional().describe("The line's words with when each is said. Needed for styles that follow the voice; captions_make fills it in.") })).min(1).max(400).describe("Each line with when it appears and disappears. Keep a line to about 40 characters; split longer sentences."),
      style: z.enum(["plain", "highlight", "fill", "build", "word"]).default("plain").describe("plain: the whole line. highlight: the word being said is in the accent colour. fill: words take the accent colour as they are said and keep it. build: words appear as they are said. word: one big word at a time."),
      position: position.default("bottom"),
      box: z.boolean().default(false).describe("Put a panel behind the text instead of a shadow."),
      background: panel,
      ...look,
    }),
    shift: (p, by) => {
      for (const line of p.lines) {
        line.from += by;
        line.to += by;
        // A word said just before its line shows counts from the line's start.
        for (const word of line.words ?? []) word.at = Math.max(line.from, word.at + by);
      }
      return p.lines.flatMap((line: { from: number; to: number }) => [line.from, line.to]);
    },
  },
  {
    id: "burst",
    title: "Shape burst",
    summary: "Small shapes thrown out on a hit or a win.",
    timed: true,
    description: "Bursts of small squares or circles thrown out from chosen points at chosen moments. For hits, pops and celebrations.",
    params: z.object({
      bursts: z.array(z.object({ at: time, x: z.number().min(0).max(1).default(0.5), y: z.number().min(0).max(1).default(0.5) })).min(1).max(200).describe("When each burst starts and where: x and y run 0 to 1 from the top left of the picture."),
      shape: z.enum(["square", "circle"]).default("square"),
      count: z.number().int().min(4).max(200).default(48).describe("Pieces per burst."),
      life: z.number().min(0.2).max(3).default(0.9).describe("Seconds a burst lasts."),
      colors: z.array(color).min(1).max(8).default(["#ffcc33", "#ffffff", "#ff7a33"]),
      scale,
    }),
    shift: (p, by) => {
      for (const burst of p.bursts) burst.at += by;
      return p.bursts.map((burst: { at: number }) => burst.at);
    },
  },
  {
    id: "flash",
    title: "Flash",
    summary: "A flash, film burn or blink on a beat or a cut.",
    description: "Full-picture flashes at chosen moments. Each is at its fullest exactly on its moment, so a cut placed there is hidden. flash: one burst of a colour. burn: a film burn in orange and white. blink: black lids close and open like an eye. strobe: rapid on and off. It lies over the footage, so it cannot turn the picture itself negative.",
    soft: true,
    timed: true,
    params: z.object({
      at: moments.min(1).describe("The moments to flash."),
      style: z.enum(["flash", "burn", "blink", "strobe"]).default("flash"),
      length: z.number().min(0.06).max(3).default(0.35).describe("Seconds one flash takes to die away (blink: to close and open). Try 0.8 for burn."),
      strength: unit.default(1).describe("1 covers the picture completely at the peak. Not used by blink."),
      color: color.default("#ffffff").describe("For flash and strobe."),
    }),
    shift: shiftList("at"),
    caution: (p) => ((p.style === "strobe" && p.length > 0.6) || (p.style !== "blink" && tooManyFlashes(p.at)) ? FLASH_CAUTION : null),
  },
  {
    id: "look",
    title: "Picture mood",
    summary: "A mood over the whole picture: warm, night, film, dream and more.",
    description: "A mood laid over the whole picture: a colour wash, darker edges, film grain, dust, light leaks, cinema bars. It only adds colour on top. It is not colour grading: it cannot raise contrast or remove colour from the footage, so say so when someone asks for a real grade or black and white. Looks with grain make large files; keep them to the stretch that needs them.",
    soft: true,
    params: z.object({
      look: z.enum(["warm", "cold", "teal-orange", "faded", "night", "sepia", "dream", "light-leak", "film", "cinema", "clean"]).describe("clean starts from nothing, for using only the settings below."),
      strength: z.number().min(0.1).max(1.5).default(1),
      vignette: unit.optional().describe("Darker edges. Left out: what suits the look."),
      grain: unit.optional().describe("Film grain. Left out: what suits the look."),
      bars: z.number().min(1).max(4).optional().describe("Black bars that leave this shape of picture, such as 2.39 or 1.85."),
      fade: z.number().min(0).max(5).default(0).describe("Seconds to fade in and out."),
    }),
    shift: () => [],
  },
  {
    id: "tv-lines",
    title: "Old TV",
    summary: "Scan lines, noise and glitches, like an old television.",
    description: "An old television laid over the picture: scan lines, a rolling band, noise, dark rounded corners, an optional label with a red dot, and short glitches at chosen moments.",
    soft: true,
    timed: true,
    params: z.object({
      lines: unit.default(0.5).describe("How dark the scan lines are."),
      noise: unit.default(0.2),
      roll: z.boolean().default(true).describe("A pale band that rolls down the picture."),
      corners: z.boolean().default(true).describe("Dark, rounded corners."),
      glitchesAt: moments.default([]).describe("Moments for a burst of broken picture, under half a second each."),
      label: z.string().max(20).optional().describe('Words in the top left corner, such as "REC" or "PLAY".'),
    }),
    shift: shiftList("glitchesAt"),
    caution: (p) => (tooManyFlashes(p.glitchesAt) ? FLASH_CAUTION : null),
  },
  {
    id: "neon",
    title: "Neon sign",
    summary: "Words as a glowing sign that flickers on.",
    description: "Words as a glowing neon sign, optionally in a neon frame, that flickers on at the start and off at the end. Best over dark footage.",
    params: z.object({
      text: text(60).describe("Short. A line break is allowed."),
      color: color.default("#ff2bd6").describe("Colour of the light."),
      frame: z.boolean().default(false),
      frameColor: color.default("#22d3ff"),
      font: z.enum(["thin", "bold", "script"]).default("thin"),
      flicker: z.boolean().default(true),
      position: position.default("center"),
      scale,
    }),
    shift: () => [],
  },
  {
    id: "pixels",
    title: "Pixel animation",
    summary: "Pixel blocks that hide a cut, pixel rain, or pixel hearts and coins.",
    description: "Pixel art in motion. cover: blocks fill the picture, cover it completely on each moment and clear again, which hides a cut. pop: little pixel pictures pop up at each moment and float away. rain: they fall for the whole length.",
    timed: true,
    params: z
      .object({
        style: z.enum(["cover", "pop", "rain"]),
        at: moments.default([]).describe("The moments, for cover and pop. Leave half of length free before and after a cover."),
        length: z.number().min(0.3).max(5).default(1).describe("Seconds each cover or pop lasts."),
        picture: z.enum(["heart", "star", "coin", "bolt", "square"]).default("heart").describe("For pop and rain."),
        count: z.number().int().min(1).max(80).default(16).describe("Pictures per pop, or in the rain."),
        colors: z.array(color).min(1).max(8).default(["#ff4d6d", "#ffd166", "#4cc9f0", "#80ed99"]),
        scale,
      })
      .refine((p) => p.style === "rain" || p.at.length > 0, { message: "cover and pop need at least one moment", path: ["at"] }),
    shift: shiftList("at"),
  },
  {
    id: "safe-zones",
    title: "Safe zones",
    summary: "Guide lines that show where text is safe. Remove them at the end.",
    description: "Guide lines for checking a layout. tv: the 93% action and 90% text areas. thirds: the rule of thirds. vertical: the parts of a phone video that app buttons and text tend to cover; the sizes are a cautious guess, apps differ and change, so say so. It is part of the picture until it is taken off: always tell the person to have it removed before they finish the video.",
    params: z.object({
      guide: z.enum(["tv", "thirds", "vertical"]),
      top: z.number().min(0).max(0.45).default(0.14).describe("vertical only: covered part, as a share of the picture."),
      bottom: z.number().min(0).max(0.45).default(0.35),
      left: z.number().min(0).max(0.45).default(0.06),
      right: z.number().min(0).max(0.45).default(0.13),
      color: color.default("#37ff8b"),
    }),
    shift: () => [],
  },
  {
    id: "path-text",
    title: "Text on a line",
    summary: "Words that run along a wave, a circle or your own line.",
    description: "Words that follow a line across the picture: a wave, a circle, an arc, a slope, or a smooth line through points you give. They travel along it, are written onto it, or stand still.",
    params: z
      .object({
        text: text(120),
        line: z.enum(["wave", "circle", "arc", "slope", "points"]).default("wave"),
        points: z.array(z.object({ x: z.number().min(-0.2).max(1.2), y: z.number().min(-0.2).max(1.2) })).min(2).max(20).optional().describe("For line points: where the line goes, 0 to 1 from the top left."),
        motion: z.enum(["travel", "write", "still"]).default("travel"),
        x: unit.default(0.5).describe("Centre of a circle or arc."),
        y: unit.default(0.5),
        showLine: z.boolean().default(false).describe("Draw the line too, in the accent colour."),
        ...look,
      })
      .refine((p) => p.line !== "points" || p.points !== undefined, { message: "line points needs points", path: ["points"] }),
    shift: () => [],
  },
  {
    id: "title-card",
    title: "Designed title",
    summary: "A title in a ready design: paper, ink, marker, stamp, glass and more.",
    description: "A title in one of eight designs. paper: torn paper, moved by hand. ink: words on a spreading blot. marker: highlighted line by line. stamp: slammed down, slanted. split: two halves slide together. kinetic: word by word, some large. gradient: shimmering letters. glass: a glossy see-through panel (it cannot blur the footage behind it). For a plain title use title.",
    params: z.object({
      text: text(100).describe("Short works best. A line break is allowed."),
      subtitle: z.string().max(120).optional(),
      design: z.enum(["paper", "ink", "marker", "stamp", "split", "kinetic", "gradient", "glass"]),
      position: position.default("center"),
      color: color.optional().describe("Text colour. Left out: what suits the design."),
      accent: look.accent,
      scale,
    }),
    shift: () => [],
  },
  {
    id: "shapes-3d",
    title: "3D shapes",
    summary: "Turning cubes, gems, rings and balls.",
    description: "Simple shaded 3D shapes that pop in, turn and float: one large in the middle, or several around the edges, or where you place them.",
    params: z.object({
      shape: z.enum(["cube", "sphere", "pyramid", "ring", "gem"]),
      count: z.number().int().min(1).max(12).default(1),
      places: z.array(z.object({ x: unit, y: unit })).min(1).max(12).optional().describe("Where each one goes, 0 to 1 from the top left. Replaces count."),
      style: z.enum(["solid", "wire"]).default("solid"),
      spin: z.number().min(-6).max(6).default(1).describe("Turning speed; about 6 is one turn a second."),
      colors: z.array(color).min(1).max(8).default(["#6e8bff", "#ff7ab6", "#ffcc33"]),
      scale,
    }),
    shift: () => [],
  },
  {
    id: "carousel",
    title: "Picture carousel",
    summary: "Your pictures in a turning ring, a slide row, a gallery or a stack.",
    description: "Pictures shown together with a transparent background. ring: turning in 3D. slide: one after another, each in the middle for its share of the length. gallery: all at once in rows. stack: dropped on top of each other. Uses pictures the person attached or pictures in the asset library. Pictures that need a credit still need it here.",
    pictures: true,
    params: z.object({
      pictures: z.array(z.string().min(1).max(64)).min(2).max(12).describe("attachmentId or assetId of each picture, in order."),
      layout: z.enum(["ring", "slide", "gallery", "stack"]).default("slide"),
      captions: z.array(z.string().max(60)).max(12).optional().describe("Words on each picture, in the same order; an empty string for none."),
      turns: z.number().min(-5).max(5).default(1).describe("ring: whole turns over the length."),
      border: z.number().min(0).max(40).default(8),
      borderColor: color.default("#ffffff"),
      scale: z.number().min(0.3).max(1.6).default(1),
    }),
    shift: () => [],
  },
];

export const findTemplate = (id: string): Template | null => TEMPLATES.find((template) => template.id === id) ?? null;

/** The page for a built-in template: the shared helpers, then the template itself. */
export function templateHtml(id: string): string {
  if (!findTemplate(id)) throw new Error(`Unknown template: ${id}`);
  const read = (name: string) => fs.readFileSync(path.join(TEMPLATE_DIR, name), "utf8");
  return `<script>${read("_lib.js")}</script>${read(`${id}.html`)}`;
}

/** What a model needs to fill a template in: its purpose and its settings as a JSON schema. */
export function describeTemplates(): Array<{ template: string; title: string; description: string; settings: unknown }> {
  return TEMPLATES.map((template) => {
    const schema = z.toJSONSchema(template.params, { io: "input" }) as { properties?: unknown; required?: unknown };
    return { template: template.id, title: template.title, description: template.description, settings: { properties: schema.properties, required: schema.required ?? [] } };
  });
}
