// Finding sudden sounds (a pop, a hit, a shot, a clap) in a loudness curve.
//
// A sound "starts" where the level jumps well above what it was just before. Nothing here
// knows what the sound is; it reports when, and how loud.
export interface Onset {
  /** seconds from the start of the curve */
  at: number;
  /** loudness at the peak of the sound, in dB (0 = as loud as the file can be) */
  peakDb: number;
  /** how far it rose above the sound just before it */
  riseDb: number;
}

export interface OnsetOptions {
  /** a sound must rise at least this far above the preceding level */
  riseDb: number;
  /** and be at least this loud */
  floorDb: number;
  /** two sounds closer than this are one */
  minGapSeconds: number;
}

export const DEFAULT_ONSET: OnsetOptions = { riseDb: 12, floorDb: -45, minGapSeconds: 0.15 };

/** How much of the past the "level just before" is taken from. */
const LOOKBACK_SECONDS = 0.3;
/** How far ahead of an onset its peak is looked for. */
const PEAK_SECONDS = 0.1;

export function findOnsets(levels: ArrayLike<number>, hopSeconds: number, options: OnsetOptions = DEFAULT_ONSET): Onset[] {
  const lookback = Math.max(1, Math.round(LOOKBACK_SECONDS / hopSeconds));
  const peakSpan = Math.max(1, Math.round(PEAK_SECONDS / hopSeconds));
  const gap = Math.max(1, Math.round(options.minGapSeconds / hopSeconds));
  const onsets: Onset[] = [];
  let lastIndex = -Infinity;
  // The quietest recent moment is the reference, so a sound is measured against the lull before it.
  const lull = (i: number) => {
    let quietest = Infinity;
    for (let j = Math.max(0, i - lookback); j < i; j++) quietest = Math.min(quietest, levels[j]!);
    return quietest;
  };
  const loud = (i: number) => i >= 1 && levels[i]! >= options.floorDb && levels[i]! - lull(i) >= options.riseDb;
  for (let i = 1; i < levels.length; i++) {
    // Only the first loud moment of a sound is its start; while it lasts, the following ones are not.
    if (i - lastIndex < gap || !loud(i) || loud(i - 1)) continue;
    const before = lull(i);
    let peak = levels[i]!;
    for (let j = i; j < Math.min(levels.length, i + peakSpan); j++) peak = Math.max(peak, levels[j]!);
    onsets.push({ at: i * hopSeconds, peakDb: peak, riseDb: peak - before });
    lastIndex = i;
  }
  return onsets;
}

/**
 * Times worth looking at, within a budget: moments of interest first (cuts, sudden sounds),
 * then an even spread to fill what is left, never two closer than `minGap`.
 */
export function chooseTimes(durationSeconds: number, interesting: number[], budget: number, minGap = 0.4): number[] {
  const chosen: number[] = [];
  const far = (t: number) => chosen.every((c) => Math.abs(c - t) >= minGap);
  const usable = (t: number) => t >= 0 && t < durationSeconds;
  const even = (count: number) => Array.from({ length: count }, (_, i) => (durationSeconds * (i + 0.5)) / count);
  // A third of the budget is kept for an even spread, so the whole length is covered even when one part is busy.
  const reserved = Math.max(1, Math.ceil(budget / 3));
  for (const t of interesting) if (chosen.length < budget - reserved && usable(t) && far(t)) chosen.push(t);
  for (const t of even(reserved)) if (chosen.length < budget && far(t)) chosen.push(t);
  for (const count of [budget, budget * 2]) for (const t of even(count)) if (chosen.length < budget && far(t)) chosen.push(t);
  return chosen.sort((a, b) => a - b);
}
