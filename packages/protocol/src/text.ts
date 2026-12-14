// Text that Premiere itself draws: how it looks, and how it comes and goes. The movement is made of
// ordinary keyframes on the clip's Motion and Opacity, so the person can change it by hand.
import { z } from "zod";
import type { Ease } from "./easing.ts";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const TextStyleSchema = z.object({
  font: z.string().min(1).max(100).optional().describe("Name of an installed font (fonts_list). Default: a bold one that has Latin and Arabic letters."),
  size: z.number().min(8).max(1000).optional().describe("Height of the letters in pixels of the sequence. Default 9% of the picture's shorter side (97 at 1080p)."),
  color: hex.optional().describe("#rrggbb. Default white."),
  align: z.enum(["left", "center", "right"]).optional().describe("Which point of the text sits at position. Default center."),
  position: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional().describe("Middle of the text as parts of the picture: [0.5, 0.5] is the centre (default), [0.5, 0.85] the lower middle. With align left or right, x is that edge of the text."),
  tracking: z.number().min(-200).max(1000).optional().describe("Space between letters. Not for Arabic."),
  stroke: z.object({ color: hex, width: z.number().min(0.5).max(60) }).optional().describe("An outline."),
  shadow: z.boolean().optional().describe("A soft shadow. Default true, unless there is a background."),
  background: hex.optional().describe("A filled box behind the text, #rrggbb."),
  marks: z
    .array(z.object({ from: z.number().int().min(0).max(500), to: z.number().int().min(1).max(501), color: hex, by: z.enum(["words", "letters"]).optional() }))
    .max(40)
    .optional()
    .describe("Words in another colour inside the same text: from is the first word (0 is the first one), to is the word after the last. [{from:2,to:3,color:\"#ffd400\"}] colours the third word."),
});
export type TextStyle = z.infer<typeof TextStyleSchema>;

export const TEXT_MOVES = ["none", "fade", "pop", "zoom", "slideUp", "slideDown", "slideLeft", "slideRight"] as const;
export type TextMove = (typeof TEXT_MOVES)[number];

export interface TextKeys {
  effect: "motion" | "opacity";
  /** place in the effect: Motion has Position 0, Scale 1, Anchor Point 5; Opacity has Opacity 0 */
  param: number;
  /** seconds from the start of the clip; one key is a fixed value */
  keys: Array<{ time: number; value: number | [number, number]; ease: Ease }>;
}

const DISTANCE = 0.08;
const TOWARDS: Partial<Record<TextMove, [number, number]>> = { slideUp: [0, -1], slideDown: [0, 1], slideLeft: [-1, 0], slideRight: [1, 0] };

/** The keyframes of a text that comes with `enter` and goes with `exit`. `at` is where the text sits, as parts of the picture. */
export function textKeys(enter: TextMove, exit: TextMove, seconds: number, at: readonly [number, number] = [0.5, 0.5]): TextKeys[] {
  if (enter === "none" && exit === "none") return [];
  const take = Math.min(0.45, seconds / 3);
  const out: TextKeys[] = [];
  const opacity: TextKeys["keys"] = [];
  if (enter !== "none") opacity.push({ time: 0, value: 0, ease: "easeOut" }, { time: take * (enter === "pop" ? 0.4 : 1), value: 100, ease: "linear" });
  if (exit !== "none") opacity.push({ time: seconds - take, value: 100, ease: "easeIn" }, { time: seconds, value: 0, ease: "linear" });
  out.push({ effect: "opacity", param: 0, keys: opacity });

  const scales = (move: TextMove) => move === "pop" || move === "zoom";
  // Growing happens around the text, not around the middle of the picture.
  const centre: [number, number] = scales(enter) || scales(exit) ? [at[0], at[1]] : [0.5, 0.5];
  const position: TextKeys["keys"] = [];
  const shifted = (move: TextMove, sign: number): [number, number] => {
    const [x, y] = TOWARDS[move]!;
    return [centre[0] + sign * x * DISTANCE, centre[1] + sign * y * DISTANCE];
  };
  if (TOWARDS[enter]) position.push({ time: 0, value: shifted(enter, -1), ease: "easeOut" }, { time: take, value: centre, ease: "linear" });
  if (TOWARDS[exit]) position.push({ time: seconds - take, value: centre, ease: "easeIn" }, { time: seconds, value: shifted(exit, 1), ease: "linear" });
  if (scales(enter) || scales(exit)) {
    out.push({ effect: "motion", param: 5, keys: [{ time: 0, value: centre, ease: "linear" }] });
    if (position.length === 0) position.push({ time: 0, value: centre, ease: "linear" });
    const scale: TextKeys["keys"] = [];
    if (enter === "pop") scale.push({ time: 0, value: 55, ease: "easeOut" }, { time: take * 0.65, value: 110, ease: "easeInOut" }, { time: take, value: 100, ease: "linear" });
    if (enter === "zoom") scale.push({ time: 0, value: 135, ease: "easeOut" }, { time: take, value: 100, ease: "linear" });
    if (exit === "pop") scale.push({ time: seconds - take, value: 100, ease: "easeIn" }, { time: seconds, value: 55, ease: "linear" });
    if (exit === "zoom") scale.push({ time: seconds - take, value: 100, ease: "easeIn" }, { time: seconds, value: 135, ease: "linear" });
    out.push({ effect: "motion", param: 1, keys: scale });
  }
  if (position.length > 0) out.push({ effect: "motion", param: 0, keys: position });
  return out;
}
