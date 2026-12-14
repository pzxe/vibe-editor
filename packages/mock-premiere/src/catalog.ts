// The effects and transitions the simulated Premiere offers.
//
// These are stand-ins. The names follow the pattern of Premiere's own, but neither the match
// names nor the parameter lists have been read from a real Premiere: there, the catalog comes
// from Premiere itself when it connects. Nothing in Vibe Editor depends on these exact entries.
import type { Effect, EffectParam, ParamValue } from "@vibe/protocol";

type ParamSpec = [name: string, type: EffectParam["type"], value: ParamValue | null, min?: number, max?: number];

interface EffectSpec {
  matchName: string;
  name: string;
  params: ParamSpec[];
}

const build = (spec: EffectSpec, intrinsic: boolean): Effect => ({
  matchName: spec.matchName,
  name: spec.name,
  intrinsic,
  params: spec.params.map(([name, type, value, min, max], index) => ({ index, name, type, value, keyframes: [], ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) })),
});

const MOTION: EffectSpec = {
  matchName: "AE.ADBE Motion",
  name: "Motion",
  // Position and anchor point are fractions of the frame: [0.5, 0.5] is the centre.
  params: [
    ["Position", "point", [0.5, 0.5]],
    ["Scale", "number", 100, 0, 10000],
    ["Rotation", "number", 0],
    ["Anchor Point", "point", [0.5, 0.5]],
  ],
};
const OPACITY: EffectSpec = { matchName: "AE.ADBE Opacity", name: "Opacity", params: [["Opacity", "number", 100, 0, 100], ["Blend Mode", "other", null]] };
const VOLUME: EffectSpec = { matchName: "Internal Volume Stereo", name: "Volume", params: [["Bypass", "boolean", false], ["Level", "number", 0, -96, 15]] };

/** The effects every clip of that kind starts with. */
export const intrinsicEffects = (kind: "video" | "audio"): Effect[] => (kind === "video" ? [build(MOTION, true), build(OPACITY, true)] : [build(VOLUME, true)]);

const VIDEO_EFFECTS: EffectSpec[] = [
  { matchName: "AE.ADBE Gaussian Blur 2", name: "Gaussian Blur", params: [["Blurriness", "number", 0, 0, 1000], ["Blur Dimensions", "other", null], ["Repeat Edge Pixels", "boolean", false]] },
  { matchName: "AE.ADBE AECrop", name: "Crop", params: [["Left", "number", 0, 0, 100], ["Top", "number", 0, 0, 100], ["Right", "number", 0, 0, 100], ["Bottom", "number", 0, 0, 100], ["Zoom", "boolean", false]] },
  { matchName: "AE.ADBE Horizontal Flip", name: "Horizontal Flip", params: [] },
  { matchName: "AE.ADBE Black & White", name: "Black & White", params: [] },
  { matchName: "AE.ADBE Tint", name: "Tint", params: [["Map Black To", "color", "#000000"], ["Map White To", "color", "#ffffff"], ["Amount to Tint", "number", 100, 0, 100]] },
  { matchName: "AE.ADBE Brightness & Contrast 2", name: "Brightness & Contrast", params: [["Brightness", "number", 0, -150, 150], ["Contrast", "number", 0, -100, 100]] },
  { matchName: "AE.ADBE Lumetri", name: "Lumetri Color", params: [["Temperature", "number", 0, -100, 100], ["Exposure", "number", 0, -5, 5], ["Contrast", "number", 0, -100, 100], ["Saturation", "number", 100, 0, 200], ["Curves", "other", null]] },
  { matchName: "AE.ADBE Geometry2", name: "Transform", params: [["Position", "point", [0.5, 0.5]], ["Scale", "number", 100, 0, 10000], ["Rotation", "number", 0], ["Opacity", "number", 100, 0, 100]] },
];

const VIDEO_TRANSITIONS = [
  { matchName: "AE.ADBE Cross Dissolve New", name: "Cross Dissolve" },
  { matchName: "AE.ADBE Dip To Black", name: "Dip to Black" },
  { matchName: "AE.ADBE Dip To White", name: "Dip to White" },
  { matchName: "AE.ADBE Push", name: "Push" },
];

export const SIMULATED_CATALOG = {
  effects: VIDEO_EFFECTS.map(({ matchName, name }) => ({ matchName, name })),
  transitions: VIDEO_TRANSITIONS,
};

/** A fresh copy of a catalog effect with its default settings, or null when there is no such effect. */
export function createEffect(matchName: string): Effect | null {
  const spec = VIDEO_EFFECTS.find((effect) => effect.matchName === matchName);
  return spec ? build(spec, false) : null;
}

export const transitionName = (matchName: string): string | null => VIDEO_TRANSITIONS.find((t) => t.matchName === matchName)?.name ?? null;
