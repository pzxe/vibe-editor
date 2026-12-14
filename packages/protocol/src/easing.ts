// Easing by dense keyframes.
//
// Premiere's scripting interface can set a keyframe's interpolation to linear, bezier or hold,
// but gives no control over bezier handles. So a smooth start or stop cannot be asked for
// directly. Instead the curve is sampled: extra keyframes are placed along it, a couple of
// frames apart, with straight lines between them. At that spacing the result is not
// distinguishable from a true curve.
import type { Keyframe } from "./snapshot.ts";

export const EASES = ["linear", "hold", "easeIn", "easeOut", "easeInOut"] as const;
export type Ease = (typeof EASES)[number];

export type KeyValue = number | [number, number];

/** A keyframe as an edit asks for it: `ease` describes the travel from this keyframe to the next. */
export interface EasedKey {
  time: number;
  value: KeyValue;
  ease: Ease;
}

/** Most extra keyframes placed between two keyframes. */
export const MAX_SAMPLES_PER_SEGMENT = 24;
const FRAMES_BETWEEN_SAMPLES = 2;

/** Progress (0 to 1) along an eased move, at fraction `t` (0 to 1) of its time. */
export function easeAt(ease: Ease, t: number): number {
  const x = Math.min(1, Math.max(0, t));
  switch (ease) {
    case "linear":
      return x;
    case "hold":
      return x >= 1 ? 1 : 0;
    case "easeIn":
      return x * x * x;
    case "easeOut":
      return 1 - (1 - x) ** 3;
    case "easeInOut":
      return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
  }
}

function mix(from: KeyValue, to: KeyValue, progress: number): KeyValue {
  const lerp = (a: number, b: number) => a + (b - a) * progress;
  if (typeof from === "number" && typeof to === "number") return lerp(from, to);
  if (typeof from !== "number" && typeof to !== "number") return [lerp(from[0], to[0]), lerp(from[1], to[1])];
  return from; // mixed kinds are rejected before this is reached
}

/**
 * Turns the keyframes an edit asks for into the keyframes Premiere is given.
 * `keys` must be in time order. Sample times land on frame boundaries.
 */
export function expandKeyframes(keys: EasedKey[], frameRate: number): Keyframe[] {
  const out: Keyframe[] = [];
  keys.forEach((key, i) => {
    const next = keys[i + 1];
    out.push({ time: key.time, value: key.value, interpolation: key.ease === "hold" ? "hold" : "linear" });
    if (!next || key.ease === "linear" || key.ease === "hold") return;
    const length = next.time - key.time;
    const count = Math.min(MAX_SAMPLES_PER_SEGMENT, Math.floor((length * frameRate) / FRAMES_BETWEEN_SAMPLES));
    let last = key.time;
    for (let n = 1; n < count; n++) {
      const time = Math.round((key.time + (length * n) / count) * frameRate) / frameRate;
      if (time <= last + 1e-6 || time >= next.time - 1e-6) continue;
      out.push({ time, value: mix(key.value, next.value, easeAt(key.ease, (time - key.time) / length)), interpolation: "linear" });
      last = time;
    }
  });
  return out;
}
