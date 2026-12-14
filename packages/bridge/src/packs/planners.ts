// The working-out behind the built-in workflow helpers. Everything here is plain arithmetic on
// a snapshot and on measurements: no files, no network, no Premiere. Each function returns
// ordinary editing operations, which then go through the same pipeline as any other edit.
import { joinWords, splitWords } from "../analysis/corrections.ts";
import type { Clip, Effect, Operation, SequenceSnapshot, Track } from "@vibe/protocol";

const EPSILON = 1e-6;

// ---------- cutting out pauses ----------

export interface Stretch {
  start: number;
  end: number;
}

export interface PausePlanInput {
  sequence: SequenceSnapshot;
  /** the media file whose pauses are being cut; every clip of it on the timeline is treated together */
  mediaPath: string;
  /** quiet stretches, in seconds of the media file */
  silences: Stretch[];
  /** chosen stretches of what is said, in seconds of the media file: cut exactly as they are */
  chosen?: Stretch[];
  /** how much quiet to leave on each side of a pause */
  keepSeconds: number;
  /** slide what follows to the left so no holes are left */
  closeGaps: boolean;
}

export type PausePlan =
  /** first pass: the clips have to be cut at the edges of the pauses */
  | { stage: "cut"; operations: Operation[]; pauses: number; more: boolean; warnings: string[] }
  /** second pass: the silent pieces exist as clips of their own and can be taken out */
  | { stage: "remove"; operations: Operation[]; pauses: number; pieces: number; removedSeconds: number; more: boolean; warnings: string[] }
  | { stage: "nothing"; reason: string; warnings: string[]; /** pauses are there, but they do not fit in one edit */ tooMany?: true };

/** How many pauses one pass handles, so the edit stays within what one plan may hold. */
export const MAX_PAUSES_PER_PASS = 40;
const MAX_OPERATIONS = 200;

const samePath = (a: string, b: string) => a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

interface Located {
  clip: Clip;
  track: Track;
  kind: "video" | "audio";
}

function everyClip(sequence: SequenceSnapshot): Located[] {
  return [
    ...sequence.videoTracks.flatMap((track) => track.clips.map((clip) => ({ clip, track, kind: "video" as const }))),
    ...sequence.audioTracks.flatMap((track) => track.clips.map((clip) => ({ clip, track, kind: "audio" as const }))),
  ];
}

/**
 * Where a pause falls on the timeline inside one clip, on frame boundaries, or null when it
 * does not touch the clip. An edge that would leave a sliver of under two frames is moved to
 * the clip's own edge, so the same answer comes out before and after the clip has been cut.
 */
function pauseInClip(clip: Clip, pause: Stretch, frameRate: number): Stretch | null {
  const frame = 1 / frameRate;
  const snap = (t: number) => Math.round(t * frameRate) / frameRate;
  let lo = snap(clip.start + (pause.start - clip.sourceIn));
  let hi = snap(clip.start + (pause.end - clip.sourceIn));
  if (lo < clip.start + 2 * frame - EPSILON) lo = clip.start;
  if (hi > clip.end - 2 * frame + EPSILON) hi = clip.end;
  return hi - lo < 3 * frame - EPSILON ? null : { start: lo, end: hi };
}

/**
 * Takes as many pauses as fit in one edit. A recording with six sound tracks needs seven cuts
 * where one with a single track needs two, so how many fit depends on the timeline.
 */
export function planPauseCut(input: PausePlanInput): PausePlan {
  for (let most = MAX_PAUSES_PER_PASS; ; most = Math.floor(most / 2)) {
    const plan = planSomePauses(input, most);
    if (plan.stage !== "nothing" || !plan.tooMany || most <= 1) return plan;
  }
}

function planSomePauses(input: PausePlanInput, most: number): PausePlan {
  const { sequence } = input;
  const warnings: string[] = [];
  const ofMedia = everyClip(sequence).filter((entry) => entry.clip.mediaPath !== undefined && samePath(entry.clip.mediaPath, input.mediaPath));
  const targets = ofMedia.filter((entry) => entry.clip.speed === 1 && !entry.clip.reversed);
  if (targets.length < ofMedia.length) warnings.push("Clips of this recording that play faster, slower or backwards were left alone.");
  if (targets.length === 0) return { stage: "nothing", reason: "No clip of that recording at normal speed is on the timeline.", warnings };

  const keep = Math.max(0, input.keepSeconds);
  const wanted = [
    ...input.silences.map((s) => ({ start: s.start + keep, end: s.end - keep })).filter((s) => s.end - s.start >= 0.2),
    ...(input.chosen ?? []).filter((s) => s.end > s.start).map((s) => ({ ...s })),
  ].sort((a, b) => a.start - b.start);
  // A chosen stretch next to a pause is one cut with it, not two with a sliver between.
  const pauses: Stretch[] = [];
  for (const stretch of wanted) {
    const last = pauses[pauses.length - 1];
    if (last && stretch.start <= last.end + 0.1) last.end = Math.max(last.end, stretch.end);
    else pauses.push(stretch);
  }
  // A pause counts for as long as some clip still shows it; once its pieces are removed it is gone.
  const present = pauses.filter((pause) => targets.some((entry) => pauseInClip(entry.clip, pause, sequence.frameRate) !== null));
  if (present.length === 0) return { stage: "nothing", reason: "No pause that long is left in the clips of that recording.", warnings };
  // Two cuts for each pause on every track, and later one removal and one move: both must fit in one edit.
  const tracksUsed = new Set(targets.map((entry) => `${entry.kind}:${entry.track.index}`)).size;
  const fits = Math.max(1, Math.min(most, Math.floor(MAX_OPERATIONS / (2 * tracksUsed))));
  const needsCut = (pause: Stretch) =>
    targets.some(({ clip }) => {
      const inside = pauseInClip(clip, pause, sequence.frameRate);
      return inside !== null && (inside.start > clip.start + EPSILON || inside.end < clip.end - EPSILON);
    });
  // Pauses that are pieces of their own already go first, before any more cuts are made.
  const firstUncut = present.findIndex(needsCut);
  const now = present.slice(0, firstUncut > 0 ? Math.min(firstUncut, fits) : fits);
  const more = present.length > now.length;

  // ---- do the clips still have to be cut? ----
  const cuts: Operation[] = [];
  for (const { clip } of targets) {
    const at = new Set<number>();
    for (const pause of now) {
      const inside = pauseInClip(clip, pause, sequence.frameRate);
      if (!inside) continue;
      if (inside.start > clip.start + EPSILON) at.add(inside.start);
      if (inside.end < clip.end - EPSILON) at.add(inside.end);
    }
    // Latest first: the first piece keeps the clip's id, so every cut can name the same clip.
    for (const time of [...at].sort((a, b) => b - a)) cuts.push({ type: "clip.split", clipId: clip.id, at: time });
  }
  if (cuts.length > 0) {
    if (cuts.length > MAX_OPERATIONS) return { stage: "nothing", reason: "That would take more cuts than one edit can hold. Do one clip at a time.", warnings, tooMany: true };
    return { stage: "cut", operations: cuts, pauses: now.length, more, warnings };
  }

  // ---- the silent pieces are clips of their own now ----
  const silent = targets.filter(({ clip }) =>
    now.some((pause) => {
      const inside = pauseInClip(clip, pause, sequence.frameRate);
      return inside !== null && Math.abs(inside.start - clip.start) < EPSILON && Math.abs(inside.end - clip.end) < EPSILON;
    }),
  );
  if (silent.length === 0) return { stage: "nothing", reason: "No pause that long is left in the clips of that recording.", warnings };
  const gone = new Set(silent.map((entry) => entry.clip.id));
  const operations: Operation[] = silent.map((entry) => ({ type: "clip.remove", clipId: entry.clip.id }));

  // the stretches of timeline that disappear, merged
  const removed: Stretch[] = [];
  for (const { clip } of [...silent].sort((a, b) => a.clip.start - b.clip.start)) {
    const last = removed[removed.length - 1];
    if (last && clip.start <= last.end + EPSILON) last.end = Math.max(last.end, clip.end);
    else removed.push({ start: clip.start, end: clip.end });
  }
  const removedSeconds = removed.reduce((sum, r) => sum + (r.end - r.start), 0);
  const first = removed[0]!.start;

  if (input.closeGaps) {
    const affected = new Set(silent.map((entry) => `${entry.kind}:${entry.track.index}`));
    const tracks = [...sequence.videoTracks.map((track) => ({ track, kind: "video" as const })), ...sequence.audioTracks.map((track) => ({ track, kind: "audio" as const }))];
    const shiftBefore = (t: number) => removed.reduce((sum, r) => sum + Math.max(0, Math.min(t, r.end) - r.start), 0);
    const moves: Operation[] = [];
    let blocked: string | null = null;
    for (const { track, kind } of tracks) {
      const staying = track.clips.filter((clip) => !gone.has(clip.id)).sort((a, b) => a.start - b.start);
      if (!affected.has(`${kind}:${track.index}`)) {
        const later = staying.filter((clip) => clip.end > first + EPSILON);
        if (later.length > 0) warnings.push(`${track.name} is not moved: ${later.length === 1 ? `"${later[0]!.name}"` : `${later.length} clips`} from ${Math.round(later[0]!.start * 100) / 100} s on will no longer line up with what was shortened.`);
        continue;
      }
      for (const clip of staying) {
        const shift = shiftBefore(clip.start);
        if (shift < EPSILON) continue;
        // a clip that lies across a removed stretch cannot slide without landing on its neighbour
        if (removed.some((r) => clip.start < r.end - EPSILON && clip.end > r.start + EPSILON)) blocked = `"${clip.name}" on ${track.name} lies across a pause that is being cut on another track`;
        moves.push({ type: "clip.move", clipId: clip.id, start: Math.round((clip.start - shift) * sequence.frameRate) / sequence.frameRate });
      }
    }
    if (blocked) {
      warnings.push(`The gaps were left open, because ${blocked}.`);
    } else {
      operations.push(...moves);
      if (sequence.markers.some((marker) => marker.start > first + EPSILON)) warnings.push("Markers after the first cut stay where they are and no longer mark the same moments.");
    }
  }
  if (operations.length > MAX_OPERATIONS) return { stage: "nothing", reason: "That would take more steps than one edit can hold. Leave the gaps open, or do one clip at a time.", warnings, tooMany: true };
  return { stage: "remove", operations, pauses: now.length, pieces: silent.length, removedSeconds, more, warnings };
}

// ---------- captions from speech ----------

export interface SpokenWord {
  at: number;
  until: number;
  word: string;
}
export interface Spoken {
  from: number;
  to: number;
  text: string;
  words: SpokenWord[];
}
export interface CaptionLine {
  text: string;
  from: number;
  to: number;
  /** each word with the moment it is said, for styles that follow the voice */
  words: Array<{ at: number; text: string }>;
}

/** Letters that are twice as wide count double, so a line of Chinese is not twice as long as one of English. */
const widthOf = (text: string) => [...text].reduce((sum, letter) => sum + (/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u.test(letter) ? 2 : /\p{M}/u.test(letter) ? 0 : 1), 0);

/**
 * Breaks speech into caption lines: at most `maxChars` characters, never longer than
 * `maxSeconds`, broken early at the end of a sentence or at a pause in the speech.
 * Times are whatever the words carry (timeline seconds).
 */
export function captionLines(spoken: Spoken[], options: { maxChars?: number; maxSeconds?: number } = {}): CaptionLine[] {
  const maxChars = options.maxChars ?? 38;
  const maxSeconds = options.maxSeconds ?? 4;
  const words: SpokenWord[] = [];
  for (const sentence of spoken) {
    if (sentence.words.length > 0) words.push(...sentence.words.map((w) => ({ ...w, word: w.word.trim() })).filter((w) => w.word !== ""));
    else {
      // no word times: spread the sentence's words evenly over its length
      const parts = splitWords(sentence.text);
      const each = (sentence.to - sentence.from) / Math.max(1, parts.length);
      parts.forEach((word, i) => words.push({ word, at: sentence.from + i * each, until: sentence.from + (i + 1) * each }));
    }
  }
  words.sort((a, b) => a.at - b.at);
  const lines: CaptionLine[] = [];
  let current: SpokenWord[] = [];
  const flush = () => {
    if (current.length === 0) return;
    lines.push({ text: joinWords(current.map((w) => w.word)), from: current[0]!.at, to: current[current.length - 1]!.until, words: current.map((w) => ({ at: w.at, text: w.word })) });
    current = [];
  };
  for (const word of words) {
    const last = current[current.length - 1];
    if (last) {
      const length = widthOf(joinWords([...current, word].map((w) => w.word)));
      const sentenceEnded = /[.!?…؟。！？।۔]["')\]»”]?$/.test(last.word) && length > 14;
      if (length > maxChars || word.until - current[0]!.at > maxSeconds || word.at - last.until > 0.7 || sentenceEnded) flush();
    }
    current.push(word);
  }
  flush();
  // Each line stays up a moment after its last word, but never into the next line, and never for under half a second if there is room.
  return lines.map((line, i) => {
    const next = lines[i + 1]?.from ?? Infinity;
    const to = Math.min(next, Math.max(line.to + 0.25, line.from + 0.5));
    return { ...line, to: Math.max(to, line.from + 0.05) };
  });
}

/** Groups caption lines into graphics no longer than `maxSeconds` each, starting and ending on frames. */
export function captionChunks(lines: CaptionLine[], frameRate: number, maxSeconds = 150, maxLines = 300): Array<{ startsAt: number; duration: number; lines: CaptionLine[] }> {
  const chunks: Array<{ startsAt: number; duration: number; lines: CaptionLine[] }> = [];
  let group: CaptionLine[] = [];
  const close = () => {
    if (group.length === 0) return;
    const startsAt = Math.floor(Math.max(0, group[0]!.from - 0.1) * frameRate) / frameRate;
    const end = Math.ceil((group[group.length - 1]!.to + 0.1) * frameRate) / frameRate;
    chunks.push({ startsAt, duration: end - startsAt, lines: group });
    group = [];
  };
  for (const line of lines) {
    if (group.length > 0 && (line.to - group[0]!.from > maxSeconds || group.length >= maxLines)) close();
    group.push(line);
  }
  close();
  return chunks;
}

/** The lowest audio track that is on and empty for the whole stretch, or null. */
export function freeAudioTrack(sequence: SequenceSnapshot, stretch: Stretch): number | null {
  const track = [...sequence.audioTracks].sort((a, b) => a.index - b.index).find((t) => !t.muted && t.clips.every((clip) => clip.end <= stretch.start + EPSILON || clip.start >= stretch.end - EPSILON));
  return track ? track.index : null;
}

/** The lowest video track above `aboveIndex` that is empty for every one of the stretches, or null. */
export function freeVideoTrack(sequence: SequenceSnapshot, aboveIndex: number, stretches: Stretch[]): number | null {
  const track = sequence.videoTracks
    .filter((t) => t.index > aboveIndex)
    .sort((a, b) => a.index - b.index)
    .find((t) => stretches.every((s) => t.clips.every((clip) => clip.end <= s.start + EPSILON || clip.start >= s.end - EPSILON)));
  return track ? track.index : null;
}

// ---------- motion presets ----------

export const MOTION_PRESETS = ["punch-in", "slow-zoom", "pop", "fade-in", "fade-out", "fade-in-out"] as const;
export type MotionPreset = (typeof MOTION_PRESETS)[number];

export interface MotionInput {
  clip: Clip;
  frameRate: number;
  preset: MotionPreset;
  /** punch-in: the moments to zoom in at, timeline seconds */
  atSeconds?: number[];
  /** how much bigger, in percent of the clip's size. punch-in default 15, slow-zoom default 8 */
  amountPercent?: number;
  /** punch-in: how long it stays zoomed (default 1.2). fades: how long the fade lasts (default 0.5) */
  seconds?: number;
}

export interface MotionPlan {
  operations: Operation[];
  /** what was set, in words */
  did: string;
  warnings: string[];
}

type Key = { time: number; value: number; ease: "linear" | "hold" | "easeIn" | "easeOut" | "easeInOut" };

function findParam(effects: Effect[] | undefined, matchName: string, name: RegExp, usualIndex: number): { effectIndex: number; paramIndex: number; value: number; animated: boolean } | null {
  const effectIndex = (effects ?? []).findIndex((effect) => effect.matchName === matchName);
  if (effectIndex < 0) return null;
  const params = effects![effectIndex]!.params;
  // Premiere shows names in the person's language, so the usual position is the fallback.
  const param = params.find((p) => name.test(p.name) && p.type === "number") ?? params.find((p) => p.index === usualIndex && p.type === "number");
  if (!param) return null;
  return { effectIndex, paramIndex: param.index, value: typeof param.value === "number" ? param.value : 100, animated: param.keyframes.length > 0 };
}

/** Works out the keyframes for a preset. A string is the reason it cannot be done. */
export function planMotion(input: MotionInput): MotionPlan | string {
  const { clip, frameRate, preset } = input;
  const frame = 1 / frameRate;
  const snap = (t: number) => Math.round(t * frameRate) / frameRate;
  const length = clip.end - clip.start;
  const warnings: string[] = [];
  const fades = preset === "fade-in" || preset === "fade-out" || preset === "fade-in-out";
  const target = fades ? findParam(clip.effects, "AE.ADBE Opacity", /opacity/i, 0) : findParam(clip.effects, "AE.ADBE Motion", /scale/i, 1);
  if (!target) return `"${clip.name}" has no ${fades ? "Opacity" : "Motion"} setting that can be animated (only clips on video tracks do).`;
  if (target.animated) warnings.push(`The ${fades ? "opacity" : "size"} of "${clip.name}" was already animated; that animation is replaced.`);
  const base = fades ? 100 : target.value;
  const keys: Key[] = [];
  let did: string;

  if (preset === "punch-in") {
    const amount = input.amountPercent ?? 15;
    const hold = input.seconds ?? 1.2;
    const zoomed = base * (1 + amount / 100);
    const rise = 0.2;
    const fall = 0.35;
    const moments = [...new Set((input.atSeconds ?? []).map(snap))].sort((a, b) => a - b);
    if (moments.length === 0) return "A punch-in needs at least one moment (atSeconds).";
    let freeFrom = clip.start;
    let used = 0;
    for (const at of moments) {
      const end = at + rise + hold + fall;
      if (at < clip.start - EPSILON || end > clip.end + EPSILON) {
        warnings.push(`${Math.round(at * 100) / 100} s was skipped: the zoom would not fit inside the clip.`);
        continue;
      }
      if (at < freeFrom + frame - EPSILON && used > 0) {
        warnings.push(`${Math.round(at * 100) / 100} s was skipped: the picture is still zoomed in from the moment before.`);
        continue;
      }
      if (keys.length === 0 && at > clip.start + frame) keys.push({ time: clip.start, value: base, ease: "linear" });
      keys.push({ time: at, value: base, ease: "easeOut" }, { time: snap(at + rise), value: zoomed, ease: "linear" }, { time: snap(at + rise + hold), value: zoomed, ease: "easeInOut" }, { time: snap(end), value: base, ease: "linear" });
      freeFrom = snap(end);
      used++;
    }
    if (used === 0) return `None of those moments fit inside "${clip.name}", which runs from ${Math.round(clip.start * 100) / 100} to ${Math.round(clip.end * 100) / 100} seconds. Each zoom needs ${Math.round((rise + hold + fall) * 100) / 100} seconds.`;
    did = `${used} punch-in${used === 1 ? "" : "s"} of ${amount}% on "${clip.name}", each held for ${hold} s`;
  } else if (preset === "slow-zoom") {
    const amount = input.amountPercent ?? 8;
    if (length < 4 * frame) return "The clip is too short for a slow zoom.";
    keys.push({ time: clip.start, value: base, ease: "linear" }, { time: snap(clip.end - frame), value: base * (1 + amount / 100), ease: "linear" });
    did = `a slow zoom of ${amount}% over the whole of "${clip.name}"`;
  } else if (preset === "pop") {
    if (length < 0.5) return "The clip is too short for a pop.";
    keys.push({ time: clip.start, value: 0, ease: "easeOut" }, { time: snap(clip.start + 0.2), value: base * 1.12, ease: "easeInOut" }, { time: snap(clip.start + 0.32), value: base, ease: "linear" });
    did = `"${clip.name}" pops in over a third of a second`;
  } else {
    const seconds = input.seconds ?? 0.5;
    const both = preset === "fade-in-out";
    if (seconds < 2 * frame) return "A fade needs to last at least two frames.";
    if (length < (both ? 2 : 1) * seconds + 2 * frame) return `The clip is too short for ${both ? "two fades" : "a fade"} of ${seconds} seconds.`;
    if (preset !== "fade-out") keys.push({ time: clip.start, value: 0, ease: "easeOut" }, { time: snap(clip.start + seconds), value: 100, ease: "linear" });
    if (preset !== "fade-in") keys.push({ time: snap(clip.end - frame - seconds), value: 100, ease: "easeIn" }, { time: snap(clip.end - frame), value: 0, ease: "linear" });
    did = `"${clip.name}" ${preset === "fade-in" ? "fades in" : preset === "fade-out" ? "fades out" : "fades in and out"} over ${seconds} s`;
  }
  // two keyframes may not share a time
  const unique = keys.filter((key, i) => i === 0 || key.time - keys[i - 1]!.time > EPSILON);
  return { operations: [{ type: "effect.setKeyframes", clipId: clip.id, effectIndex: target.effectIndex, paramIndex: target.paramIndex, keyframes: unique }], did, warnings };
}
