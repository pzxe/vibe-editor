// Editing operations: the closed set of changes Vibe Editor can make to a sequence.
//
// Everything in this file is pure. `simulate` predicts what an operation does to a snapshot,
// and that one prediction is used four ways: to validate a plan before it is shown, to draw
// the before/after preview, to compute the inverse for undo, and to verify what Premiere
// actually did afterwards.
import { z } from "zod";
import { EASES, expandKeyframes } from "./easing.ts";
import type { EasedKey } from "./easing.ts";
import { ParamValueSchema } from "./snapshot.ts";
import type { Clip, Effect, EffectParam, Keyframe, Marker, ParamValue, SequenceSnapshot, Track, Transition } from "./snapshot.ts";
import { TEXT_MOVES, TextStyleSchema } from "./text.ts";
import { formatTimecode } from "./time.ts";

const seconds = z.number().finite().nonnegative().max(86_400);
const clipId = z.string().min(1).max(256);
const index = z.number().int().nonnegative().max(999);
const matchName = z.string().min(1).max(256);
const finite = z.number().finite();
const edge = z.enum(["start", "end"]);
const itemId = z.string().min(1).max(256);
const pixels = z.number().int().min(16).max(8192);

/** What the id of an asset in the library looks like. */
export const ASSET_ID = /^ast-[a-z0-9]{6,32}$/;

/** What the id of a rendered graphic looks like. */
export const GRAPHIC_ID = /^gfx-[a-z0-9]{6,32}$/;

/** Most keyframes one parameter may end up with after easing is sampled. */
export const MAX_KEYFRAMES = 2000;

export const OperationSchema = z.discriminatedUnion("type", [
  /** Moves a clip in time and optionally to another track of the same kind. */
  z.object({ type: z.literal("clip.move"), clipId, start: seconds, trackIndex: z.number().int().nonnegative().max(199).optional() }),
  /** Sets a clip's timeline start and end. The frames stay where they are; only the edges move. */
  z.object({ type: z.literal("clip.trim"), clipId, start: seconds, end: seconds }),
  z.object({ type: z.literal("clip.remove"), clipId }),
  z.object({ type: z.literal("clip.setDisabled"), clipId, disabled: z.boolean() }),
  /** Cuts a clip in two at a timeline time. Both halves keep the clip's effects. */
  z.object({ type: z.literal("clip.split"), clipId, at: seconds }),
  z.object({ type: z.literal("clip.rename"), clipId, name: z.string().min(1).max(200) }),
  z.object({ type: z.literal("track.setMuted"), trackKind: z.enum(["video", "audio"]), trackIndex: z.number().int().nonnegative().max(199), muted: z.boolean() }),
  /** Adds an effect after the clip's existing ones. Its parameters are known only once Premiere has created it. */
  z.object({ type: z.literal("effect.add"), clipId, matchName }),
  /** `matchName`, when given, must be the effect at that position; it guards an undo against a list that has since changed. */
  z.object({ type: z.literal("effect.remove"), clipId, effectIndex: index, matchName: matchName.optional() }),
  /** Sets a parameter that does not change over time. */
  z.object({ type: z.literal("effect.setParam"), clipId, effectIndex: index, paramIndex: index, value: ParamValueSchema }),
  /** Replaces all of a parameter's keyframes. An empty list makes it constant again. Times are timeline seconds. */
  z.object({
    type: z.literal("effect.setKeyframes"),
    clipId,
    effectIndex: index,
    paramIndex: index,
    keyframes: z.array(z.object({ time: seconds, value: z.union([finite, z.tuple([finite, finite])]), ease: z.enum(EASES).default("linear") })).max(MAX_KEYFRAMES),
  }),
  z.object({ type: z.literal("transition.add"), clipId, edge, matchName, duration: seconds }),
  z.object({ type: z.literal("transition.remove"), clipId, edge }),
  /**
   * Puts a graphic Vibe Editor rendered on a video track as a new clip. The model names the
   * graphic by id; `file`, `name` and `duration` are filled in by the bridge from its own
   * record of that graphic (whatever the model wrote there is discarded), so a path on disk
   * never comes from the model.
   */
  z.object({
    type: z.literal("graphic.place"),
    graphicId: z.string().regex(GRAPHIC_ID),
    trackIndex: z.number().int().nonnegative().max(199),
    start: seconds,
    file: z.string().min(1).max(2048).optional(),
    name: z.string().min(1).max(200).optional(),
    duration: seconds.optional(),
  }),
  /**
   * Puts an asset from the library on the timeline as a new clip: a sound on an audio track, a
   * picture or video on a video track. As with graphics, the model names the asset by id and the
   * bridge fills in `file`, `name`, `mediaKind` and `duration` from its own record. For a picture,
   * `duration` is how long it stays up; for sound and video it may only shorten the clip.
   */
  z.object({
    type: z.literal("asset.place"),
    assetId: z.string().regex(ASSET_ID),
    trackIndex: z.number().int().nonnegative().max(199),
    start: seconds,
    duration: seconds.optional(),
    file: z.string().min(1).max(2048).optional(),
    name: z.string().min(1).max(200).optional(),
    mediaKind: z.enum(["audio", "video", "image"]).optional(),
  }),
  /** Takes a rendered graphic off the timeline. Its file stays, so it can be placed again. The bridge refuses this for any clip that is not one of its graphics. */
  z.object({ type: z.literal("graphic.remove"), clipId }),
  z.object({ type: z.literal("marker.add"), name: z.string().min(1).max(200), start: seconds, duration: seconds.default(0), markerType: z.string().max(64).default("Comment") }),
  z.object({ type: z.literal("marker.remove"), name: z.string().min(1).max(200), start: seconds }),

  // ---- the same clips and tracks, through more than the documented interface (see docs/LIMITS.ar.md) ----
  /** 1 is normal speed, 2 twice as fast. The clip keeps its start and its frames; its length changes. */
  z.object({ type: z.literal("clip.setSpeed"), clipId, speed: z.number().min(0.05).max(50), reversed: z.boolean().default(false) }),
  /** Links clips that belong together (a picture and its sound), or takes the link apart. */
  z.object({ type: z.literal("clips.link"), clipIds: z.array(clipId).min(1).max(50), linked: z.boolean() }),
  /** New empty tracks, after the last one of their kind. */
  z.object({ type: z.literal("track.add"), trackKind: z.enum(["video", "audio"]), count: z.number().int().min(1).max(10).default(1) }),
  /** Only a track with nothing on it. */
  z.object({ type: z.literal("track.remove"), trackKind: z.enum(["video", "audio"]), trackIndex: z.number().int().nonnegative().max(199) }),
  z.object({ type: z.literal("track.rename"), trackKind: z.enum(["video", "audio"]), trackIndex: z.number().int().nonnegative().max(199), name: z.string().min(1).max(100) }),
  z.object({ type: z.literal("track.setLocked"), trackKind: z.enum(["video", "audio"]), trackIndex: z.number().int().nonnegative().max(199), locked: z.boolean() }),
  /** A subtitle file as a caption track, whose text stays editable in Premiere. `ref` names the file; the bridge fills in `file`. */
  z.object({ type: z.literal("captions.place"), ref: z.string().min(1).max(260), start: seconds.default(0), file: z.string().min(1).max(2048).optional() }),
  /** A motion graphics template (.mogrt). `ref` names the file; the bridge fills in `file`. `texts`: setting name → new words. */
  z.object({
    type: z.literal("template.place"),
    ref: z.string().min(1).max(260),
    trackIndex: z.number().int().nonnegative().max(199),
    start: seconds,
    texts: z.array(z.object({ setting: z.string().min(1).max(200), text: z.string().max(2000) })).max(30).optional(),
    file: z.string().min(1).max(2048).optional(),
  }),
  /**
   * Words that Premiere itself draws: an ordinary text graphic, editable there. `enter` and `exit`
   * are keyframes on the clip. `replaceClipId`: a text Vibe Editor placed, taken off for this one.
   * The bridge fills in `file` and `name`.
   */
  z.object({
    type: z.literal("text.place"),
    text: z.string().min(1).max(500),
    trackIndex: z.number().int().nonnegative().max(199),
    start: seconds,
    duration: z.number().min(0.1).max(3600),
    style: TextStyleSchema.optional(),
    enter: z.enum(TEXT_MOVES).optional(),
    exit: z.enum(TEXT_MOVES).optional(),
    replaceClipId: clipId.optional(),
    file: z.string().min(1).max(2048).optional(),
    name: z.string().min(1).max(200).optional(),
  }),

  // ---- the project around the sequence. Nothing on the timeline changes; see PROJECT_ONLY. ----
  z.object({ type: z.literal("bin.create"), name: z.string().min(1).max(200), parentId: itemId.optional() }),
  z.object({ type: z.literal("item.move"), itemIds: z.array(itemId).min(1).max(200), binId: itemId }),
  z.object({ type: z.literal("item.rename"), itemId, name: z.string().min(1).max(200) }),
  /** `refs` name files the bridge knows; it fills in `files`. */
  z.object({ type: z.literal("media.import"), refs: z.array(z.string().min(1).max(260)).min(1).max(100), binId: itemId.optional(), files: z.array(z.string().min(1).max(2048)).max(100).optional() }),
  /** From project items, or (without them) an empty one with the settings of the open sequence. It becomes the open one. */
  z.object({ type: z.literal("sequence.create"), name: z.string().min(1).max(200), itemIds: z.array(itemId).max(200).optional(), width: pixels.optional(), height: pixels.optional() }),
  /** A copy of the open sequence. The open one stays open. */
  z.object({ type: z.literal("sequence.duplicate"), name: z.string().min(1).max(200) }),
  z.object({ type: z.literal("sequence.open"), sequenceId: z.string().min(1).max(128) }),
  z.object({ type: z.literal("sequence.rename"), name: z.string().min(1).max(200) }),
  z.object({ type: z.literal("sequence.resize"), width: pixels, height: pixels }),
  /** null takes a point away. */
  z.object({ type: z.literal("sequence.setInOut"), in: seconds.nullable(), out: seconds.nullable() }),
  /** Writes the open sequence to a new file, through Premiere's own export. The bridge fills in both paths. */
  z.object({ type: z.literal("sequence.export"), fileName: z.string().min(1).max(260), range: z.enum(["all", "inOut"]).default("all"), file: z.string().min(1).max(2048).optional(), presetFile: z.string().min(1).max(2048).optional() }),
]);
export type Operation = z.infer<typeof OperationSchema>;
export type OperationType = Operation["type"];

/**
 * Operations that take away something of the person's that cannot be rebuilt step by step:
 * a clip, or an effect with its settings and keyframes. They always wait for the person's own
 * confirmation and always get a checkpoint. (graphic.remove is not here: it only takes off a
 * clip Vibe Editor itself made, and the graphic's file is kept.)
 */
export const DESTRUCTIVE: ReadonlySet<OperationType> = new Set(["clip.remove", "effect.remove"]);

/**
 * Operations about the project, not about what lies on the timeline. They need no checkpoint of
 * the sequence, and whether they worked is checked where they are carried out.
 */
export const PROJECT_ONLY: ReadonlySet<OperationType> = new Set([
  "bin.create", "item.move", "item.rename", "media.import", "sequence.create", "sequence.duplicate", "sequence.open", "sequence.rename", "sequence.setInOut", "sequence.export",
]);

export class OperationError extends Error {}

const EPSILON = 1e-6;

interface Located {
  clip: Clip;
  track: Track;
  kind: "video" | "audio";
  tracks: Track[];
}

export function locateClip(sequence: SequenceSnapshot, id: string): Located | null {
  for (const [kind, tracks] of [["video", sequence.videoTracks], ["audio", sequence.audioTracks]] as const) {
    for (const track of tracks) {
      const clip = track.clips.find((c) => c.id === id);
      if (clip) return { clip, track, kind, tracks };
    }
  }
  return null;
}

function mustLocate(sequence: SequenceSnapshot, id: string): Located {
  const found = locateClip(sequence, id);
  if (!found) throw new OperationError("That clip is no longer on the timeline.");
  return found;
}

function assertFree(track: Track, start: number, end: number, ignoreId: string): void {
  const blocker = track.clips.find((c) => c.id !== ignoreId && c.start < end - EPSILON && start < c.end - EPSILON);
  if (blocker) throw new OperationError(`It would overlap "${blocker.name}" on ${track.name}.`);
}

function mustTrack(sequence: SequenceSnapshot, kind: "video" | "audio", trackIndex: number): Track {
  const track = (kind === "video" ? sequence.videoTracks : sequence.audioTracks).find((t) => t.index === trackIndex);
  if (!track) throw new OperationError(`There is no ${kind} track ${trackIndex + 1}.`);
  return track;
}

function mustParam(clip: Clip, effectIndex: number, paramIndex: number): { effect: Effect; param: EffectParam } {
  const effect = clip.effects?.[effectIndex];
  if (!effect) throw new OperationError(`"${clip.name}" has no effect number ${effectIndex}.`);
  const param = effect.params.find((p) => p.index === paramIndex);
  if (!param) {
    throw new OperationError(
      effect.params.length === 0
        ? `The parameters of "${effect.name}" are not known yet. Add the effect first, read the clip's effects, then set them in a second edit.`
        : `"${effect.name}" has no parameter number ${paramIndex}.`,
    );
  }
  return { effect, param };
}

/** Why `value` cannot be given to `param`, or null when it can. */
function valueProblem(param: EffectParam, value: ParamValue): string | null {
  const label = `"${param.name}"`;
  switch (param.type) {
    case "other":
      return `${label} is a kind of setting Vibe Editor cannot change.`;
    case "boolean":
      return typeof value === "boolean" ? null : `${label} is an on/off setting; give true or false.`;
    case "color":
      return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? null : `${label} is a colour; give it as #rrggbb.`;
    case "point":
      return Array.isArray(value) ? null : `${label} is a position; give two numbers, [x, y].`;
    case "number":
      if (typeof value !== "number") return `${label} is a number.`;
      if (param.min !== undefined && value < param.min - EPSILON) return `${label} cannot be less than ${param.min}.`;
      if (param.max !== undefined && value > param.max + EPSILON) return `${label} cannot be more than ${param.max}.`;
      return null;
  }
}

/** Keyframes are kept in timeline time, so they travel with a clip that moves. */
export function shiftKeyframes(clip: Clip, by: number): void {
  for (const effect of clip.effects ?? []) for (const param of effect.params) for (const key of param.keyframes) key.time = Math.max(0, key.time + by);
}

const transitionKey = (which: "start" | "end") => (which === "start" ? "transitionIn" : "transitionOut");

const sameMarker = (marker: Marker, name: string, start: number) => marker.name === name && Math.abs(marker.start - start) < 1e-3;

/** Returns the sequence as it should look after the operation. Throws OperationError when it cannot be done. */
/**
 * A copy of the sequence that an operation may change freely. Only the clip the operation names
 * is copied in depth; every other clip is shared with `before`, which is what keeps checking a
 * long plan on a long timeline fast. No operation changes a clip other than the one it names.
 */
function workingCopy(before: SequenceSnapshot, clipId: string | null): SequenceSnapshot {
  const tracks = (list: Track[]): Track[] => list.map((track) => ({ ...track, clips: track.clips.map((clip) => (clip.id === clipId ? structuredClone(clip) : clip)) }));
  return { ...before, markers: before.markers.map((marker) => ({ ...marker })), videoTracks: tracks(before.videoTracks), audioTracks: tracks(before.audioTracks) };
}

/**
 * What the sequence would look like after the operation. `before` is never changed. The result
 * shares its untouched clips with `before`, so treat both as read-only.
 */
export function simulate(before: SequenceSnapshot, op: Operation): SequenceSnapshot {
  const sequence = workingCopy(before, "clipId" in op ? op.clipId : null);
  switch (op.type) {
    case "clip.move": {
      const { clip, track, kind, tracks } = mustLocate(sequence, op.clipId);
      const target = op.trackIndex === undefined ? track : tracks.find((t) => t.index === op.trackIndex);
      if (!target) throw new OperationError(`There is no ${kind} track ${(op.trackIndex ?? 0) + 1}.`);
      const length = clip.end - clip.start;
      assertFree(target, op.start, op.start + length, clip.id);
      shiftKeyframes(clip, op.start - clip.start);
      clip.start = op.start;
      clip.end = op.start + length;
      if (target !== track) {
        track.clips = track.clips.filter((c) => c.id !== clip.id);
        target.clips.push(clip);
      }
      target.clips.sort((a, b) => a.start - b.start);
      break;
    }
    case "clip.trim": {
      const { clip, track } = mustLocate(sequence, op.clipId);
      if (op.end - op.start < EPSILON) throw new OperationError("The clip would have no length.");
      assertFree(track, op.start, op.end, clip.id);
      const headShift = (op.start - clip.start) * clip.speed; // source seconds removed from (or added to) the head
      const length = (op.end - op.start) * clip.speed;
      if (clip.reversed) {
        clip.sourceOut -= headShift;
        clip.sourceIn = clip.sourceOut - length;
      } else {
        clip.sourceIn += headShift;
        clip.sourceOut = clip.sourceIn + length;
      }
      if (clip.sourceIn < -EPSILON) throw new OperationError("There is no more source media before the start of this clip.");
      clip.sourceIn = Math.max(0, clip.sourceIn);
      clip.start = op.start;
      clip.end = op.end;
      track.clips.sort((a, b) => a.start - b.start);
      break;
    }
    case "clip.remove": {
      const { clip, track } = mustLocate(sequence, op.clipId);
      track.clips = track.clips.filter((c) => c.id !== clip.id);
      break;
    }
    case "clip.setDisabled":
      mustLocate(sequence, op.clipId).clip.disabled = op.disabled;
      break;
    case "clip.split": {
      const { clip, track } = mustLocate(sequence, op.clipId);
      const frame = 1 / sequence.frameRate;
      if (op.at < clip.start + frame - EPSILON || op.at > clip.end - frame + EPSILON) throw new OperationError("The cut has to be inside the clip, at least one frame from each end.");
      const second: Clip = structuredClone(clip);
      // The id is only a placeholder for this prediction; Premiere gives the new piece its own.
      second.id = `${clip.id}#second`;
      second.selected = false;
      const travelled = (op.at - clip.start) * clip.speed;
      if (clip.reversed) {
        const cut = clip.sourceOut - travelled;
        clip.sourceIn = cut;
        second.sourceOut = cut;
      } else {
        const cut = clip.sourceIn + travelled;
        clip.sourceOut = cut;
        second.sourceIn = cut;
      }
      clip.end = op.at;
      second.start = op.at;
      delete clip.transitionOut;
      delete second.transitionIn;
      track.clips.push(second);
      track.clips.sort((a, b) => a.start - b.start);
      break;
    }
    case "clip.rename":
      mustLocate(sequence, op.clipId).clip.name = op.name;
      break;
    case "graphic.place": {
      if (!op.file || !op.name || !op.duration) throw new OperationError("That graphic is not known. Make it first, then place it by its id.");
      const track = sequence.videoTracks.find((t) => t.index === op.trackIndex);
      if (!track) throw new OperationError(`There is no video track ${op.trackIndex + 1}. Use an existing track.`);
      assertFree(track, op.start, op.start + op.duration, "");
      // The id is only a placeholder for this prediction; Premiere gives the new clip its own.
      track.clips.push({ id: `${op.graphicId}@${op.start}`, name: op.name, start: op.start, end: op.start + op.duration, sourceIn: 0, sourceOut: op.duration, speed: 1, reversed: false, disabled: false, selected: false, kind: "graphic", mediaPath: op.file });
      track.clips.sort((a, b) => a.start - b.start);
      break;
    }
    case "asset.place": {
      if (!op.file || !op.name || !op.duration || !op.mediaKind) throw new OperationError("That asset is not in the library. Add it first, then place it by its id.");
      const audio = op.mediaKind === "audio";
      const track = (audio ? sequence.audioTracks : sequence.videoTracks).find((t) => t.index === op.trackIndex);
      if (!track) throw new OperationError(`There is no ${audio ? "audio" : "video"} track ${op.trackIndex + 1}. ${audio ? "A sound goes on an audio track" : "A picture or video goes on a video track"}; use an existing one.`);
      assertFree(track, op.start, op.start + op.duration, "");
      track.clips.push({ id: `${op.assetId}@${op.start}`, name: op.name, start: op.start, end: op.start + op.duration, sourceIn: 0, sourceOut: op.duration, speed: 1, reversed: false, disabled: false, selected: false, kind: audio ? "audio" : "video", mediaPath: op.file });
      track.clips.sort((a, b) => a.start - b.start);
      break;
    }
    case "graphic.remove": {
      const { clip, track, kind } = mustLocate(sequence, op.clipId);
      if (kind !== "video") throw new OperationError("That clip is not a graphic Vibe Editor made.");
      track.clips = track.clips.filter((c) => c.id !== clip.id);
      break;
    }
    case "track.setMuted": {
      const track = (op.trackKind === "video" ? sequence.videoTracks : sequence.audioTracks).find((t) => t.index === op.trackIndex);
      if (!track) throw new OperationError(`There is no ${op.trackKind} track ${op.trackIndex + 1}.`);
      track.muted = op.muted;
      break;
    }
    case "effect.add": {
      const { clip } = mustLocate(sequence, op.clipId);
      const effects = (clip.effects ??= []);
      if (effects.length >= 100) throw new OperationError("That clip already has as many effects as Vibe Editor handles.");
      // Name and parameters are placeholders: only Premiere knows them, after it has created the effect.
      effects.push({ matchName: op.matchName, name: op.matchName, intrinsic: false, params: [] });
      break;
    }
    case "effect.remove": {
      const { clip } = mustLocate(sequence, op.clipId);
      const effect = clip.effects?.[op.effectIndex];
      if (!effect) throw new OperationError(`"${clip.name}" has no effect number ${op.effectIndex}.`);
      if (op.matchName !== undefined && effect.matchName !== op.matchName && effect.name !== op.matchName) throw new OperationError("The clip's effects have changed, and that position now holds a different effect.");
      if (effect.intrinsic) throw new OperationError(`"${effect.name}" is part of every clip and cannot be removed. Its settings can be changed instead.`);
      clip.effects!.splice(op.effectIndex, 1);
      break;
    }
    case "effect.setParam": {
      const { clip } = mustLocate(sequence, op.clipId);
      const { param } = mustParam(clip, op.effectIndex, op.paramIndex);
      const problem = valueProblem(param, op.value);
      if (problem) throw new OperationError(problem);
      if (param.keyframes.length > 0) throw new OperationError(`"${param.name}" is animated with keyframes. Change the keyframes, or clear them first with an empty keyframe list.`);
      param.value = op.value;
      break;
    }
    case "effect.setKeyframes": {
      const { clip } = mustLocate(sequence, op.clipId);
      const { param } = mustParam(clip, op.effectIndex, op.paramIndex);
      if (param.type !== "number" && param.type !== "point") throw new OperationError(`"${param.name}" cannot be animated; only numbers and positions can.`);
      const keys: EasedKey[] = [...op.keyframes].sort((a, b) => a.time - b.time);
      keys.forEach((key, i) => {
        const problem = valueProblem(param, key.value);
        if (problem) throw new OperationError(problem);
        if (key.time < clip.start - EPSILON || key.time > clip.end + EPSILON) throw new OperationError(`A keyframe at ${formatTimecode(key.time, sequence.frameRate)} is outside the clip.`);
        if (i > 0 && key.time - keys[i - 1]!.time < EPSILON) throw new OperationError("Two keyframes are at the same time.");
      });
      const expanded = expandKeyframes(keys, sequence.frameRate);
      if (expanded.length > MAX_KEYFRAMES) throw new OperationError("That is more keyframes than one parameter can take. Use fewer, or a shorter eased move.");
      param.keyframes = expanded;
      break;
    }
    case "transition.add": {
      const { clip } = mustLocate(sequence, op.clipId);
      if (op.duration < 1 / sequence.frameRate - EPSILON) throw new OperationError("The transition needs a length of at least one frame.");
      if (op.duration > clip.end - clip.start + EPSILON) throw new OperationError("The transition would be longer than the clip.");
      const key = transitionKey(op.edge);
      if (clip[key]) throw new OperationError(`There is already a transition at the ${op.edge} of that clip. Remove it first.`);
      clip[key] = { matchName: op.matchName, name: op.matchName, duration: op.duration };
      break;
    }
    case "transition.remove": {
      const { clip } = mustLocate(sequence, op.clipId);
      const key = transitionKey(op.edge);
      if (!clip[key]) throw new OperationError(`There is no transition at the ${op.edge} of that clip.`);
      delete clip[key];
      break;
    }
    case "marker.add":
      if (sequence.markers.some((m) => sameMarker(m, op.name, op.start))) throw new OperationError("A marker with that name already exists at that time.");
      sequence.markers.push({ name: op.name, start: op.start, duration: op.duration, type: op.markerType });
      sequence.markers.sort((a, b) => a.start - b.start);
      break;
    case "marker.remove": {
      const index = sequence.markers.findIndex((m) => sameMarker(m, op.name, op.start));
      if (index < 0) throw new OperationError("That marker is no longer there.");
      sequence.markers.splice(index, 1);
      break;
    }
    case "clip.setSpeed": {
      const { clip, track } = mustLocate(sequence, op.clipId);
      const ratio = clip.speed / op.speed;
      const end = clip.start + (clip.end - clip.start) * ratio;
      if (end - clip.start < 1 / sequence.frameRate - EPSILON) throw new OperationError("At that speed the clip would be shorter than one frame.");
      assertFree(track, clip.start, end, clip.id);
      // Keyframes belong to the frames of the source, so they travel with them.
      for (const effect of clip.effects ?? []) for (const param of effect.params) for (const key of param.keyframes) key.time = Math.max(0, clip.start + (key.time - clip.start) * ratio);
      clip.end = end;
      clip.speed = op.speed;
      clip.reversed = op.reversed;
      break;
    }
    case "clips.link":
      for (const id of op.clipIds) mustLocate(sequence, id);
      if (op.linked && op.clipIds.length < 2) throw new OperationError("Linking needs at least two clips.");
      break;
    case "track.add": {
      const tracks = op.trackKind === "video" ? sequence.videoTracks : sequence.audioTracks;
      if (tracks.length + op.count > 99) throw new OperationError("Premiere does not take more than 99 tracks of one kind.");
      const next = Math.max(-1, ...tracks.map((t) => t.index)) + 1;
      for (let i = 0; i < op.count; i++) tracks.push({ index: next + i, name: `${op.trackKind === "video" ? "V" : "A"}${next + i + 1}`, muted: false, clips: [] });
      break;
    }
    case "track.remove": {
      const track = mustTrack(sequence, op.trackKind, op.trackIndex);
      const tracks = op.trackKind === "video" ? sequence.videoTracks : sequence.audioTracks;
      if (track.clips.length > 0) throw new OperationError(`${track.name} is not empty. Only an empty track can be removed.`);
      if (tracks.length < 2) throw new OperationError("A sequence needs at least one track of each kind.");
      tracks.splice(tracks.indexOf(track), 1);
      for (const other of tracks) if (other.index > op.trackIndex) other.index -= 1;
      break;
    }
    case "track.rename":
      mustTrack(sequence, op.trackKind, op.trackIndex).name = op.name;
      break;
    case "track.setLocked":
      mustTrack(sequence, op.trackKind, op.trackIndex);
      break;
    case "captions.place":
      if (!op.file) throw new OperationError("That subtitle file is not known. Make it first, or ask for it as an attachment.");
      break;
    case "template.place": {
      if (!op.file) throw new OperationError("That template file is not known.");
      const track = mustTrack(sequence, "video", op.trackIndex);
      // How long the template lasts is known only once it is there; the place where it starts has to be free.
      assertFree(track, op.start, op.start + 1 / sequence.frameRate, "");
      break;
    }
    case "text.place": {
      if (!op.file || !op.name) throw new OperationError("That text has not been prepared.");
      const track = mustTrack(sequence, "video", op.trackIndex);
      if (op.replaceClipId !== undefined) {
        const { clip, track: from } = mustLocate(sequence, op.replaceClipId);
        from.clips = from.clips.filter((c) => c.id !== clip.id);
      }
      assertFree(track, op.start, op.start + op.duration, "");
      track.clips.push({ id: `text@${op.trackIndex}@${op.start}`, name: op.name, start: op.start, end: op.start + op.duration, sourceIn: 0, sourceOut: op.duration, speed: 1, reversed: false, disabled: false, selected: false, kind: "graphic" });
      track.clips.sort((a, b) => a.start - b.start);
      break;
    }
    case "media.import":
      if (!op.files || op.files.length === 0) throw new OperationError("There is no file to import.");
      break;
    case "sequence.rename":
      sequence.name = op.name;
      break;
    case "sequence.resize":
      sequence.width = op.width;
      sequence.height = op.height;
      break;
    case "sequence.setInOut":
      if (op.in !== null && op.out !== null && op.out <= op.in) throw new OperationError("The out point has to be after the in point.");
      break;
    case "sequence.export":
      if (!op.file || !op.presetFile) throw new OperationError("The place to write to and the export preset are not known.");
      if (sequence.duration <= 0) throw new OperationError("The sequence is empty.");
      break;
    case "bin.create":
    case "item.move":
    case "item.rename":
    case "sequence.create":
    case "sequence.duplicate":
    case "sequence.open":
      break; // about the project; the timeline stays as it is
  }
  sequence.duration = Math.max(0, ...[...sequence.videoTracks, ...sequence.audioTracks].flatMap((t) => t.clips.map((c) => c.end)));
  return sequence;
}

/** The operation that reverses `op`, given the sequence before it ran. null when there is none. */
export function inverseOf(op: Operation, before: SequenceSnapshot): Operation | null {
  switch (op.type) {
    case "clip.move": {
      const found = locateClip(before, op.clipId);
      return found ? { type: "clip.move", clipId: op.clipId, start: found.clip.start, trackIndex: found.track.index } : null;
    }
    case "clip.trim": {
      const found = locateClip(before, op.clipId);
      return found ? { type: "clip.trim", clipId: op.clipId, start: found.clip.start, end: found.clip.end } : null;
    }
    case "clip.setDisabled": {
      const found = locateClip(before, op.clipId);
      return found ? { type: "clip.setDisabled", clipId: op.clipId, disabled: found.clip.disabled } : null;
    }
    case "marker.add":
      return { type: "marker.remove", name: op.name, start: op.start };
    case "marker.remove": {
      const marker = before.markers.find((m) => sameMarker(m, op.name, op.start));
      return marker ? { type: "marker.add", name: marker.name, start: marker.start, duration: marker.duration, markerType: marker.type } : null;
    }
    case "clip.rename": {
      const found = locateClip(before, op.clipId);
      return found && found.clip.name.length > 0 ? { type: "clip.rename", clipId: op.clipId, name: found.clip.name.slice(0, 200) } : null;
    }
    case "track.setMuted": {
      const track = (op.trackKind === "video" ? before.videoTracks : before.audioTracks).find((t) => t.index === op.trackIndex);
      return track ? { ...op, muted: track.muted } : null;
    }
    case "effect.add": {
      const found = locateClip(before, op.clipId);
      return found ? { type: "effect.remove", clipId: op.clipId, effectIndex: found.clip.effects?.length ?? 0, matchName: op.matchName } : null;
    }
    case "effect.setParam": {
      const previous = locateClip(before, op.clipId)?.clip.effects?.[op.effectIndex]?.params.find((p) => p.index === op.paramIndex)?.value;
      return previous === undefined || previous === null ? null : { ...op, value: previous };
    }
    case "effect.setKeyframes": {
      const previous = locateClip(before, op.clipId)?.clip.effects?.[op.effectIndex]?.params.find((p) => p.index === op.paramIndex)?.keyframes;
      // A bezier keyframe's handles cannot be read, so it could not be put back exactly.
      if (!previous || previous.some((key) => key.interpolation === "bezier")) return null;
      return { ...op, keyframes: previous.map((key) => ({ time: key.time, value: key.value, ease: key.interpolation === "hold" ? ("hold" as const) : ("linear" as const) })) };
    }
    case "transition.add":
      return { type: "transition.remove", clipId: op.clipId, edge: op.edge };
    case "transition.remove": {
      const previous = locateClip(before, op.clipId)?.clip[transitionKey(op.edge)];
      return previous ? { type: "transition.add", clipId: op.clipId, edge: op.edge, matchName: previous.matchName, duration: previous.duration } : null;
    }
    case "clip.setSpeed": {
      const found = locateClip(before, op.clipId);
      return found ? { type: "clip.setSpeed", clipId: op.clipId, speed: found.clip.speed, reversed: found.clip.reversed } : null;
    }
    case "clips.link":
      return { ...op, linked: !op.linked };
    case "track.add": {
      if (op.count !== 1) return null;
      const tracks = op.trackKind === "video" ? before.videoTracks : before.audioTracks;
      return { type: "track.remove", trackKind: op.trackKind, trackIndex: Math.max(-1, ...tracks.map((t) => t.index)) + 1 };
    }
    case "track.rename": {
      const track = (op.trackKind === "video" ? before.videoTracks : before.audioTracks).find((t) => t.index === op.trackIndex);
      return track?.name ? { ...op, name: track.name.slice(0, 100) } : null;
    }
    case "track.setLocked":
      return { ...op, locked: !op.locked };
    case "sequence.rename":
      return { type: "sequence.rename", name: before.name.slice(0, 200) || "Sequence" };
    case "sequence.resize":
      return { type: "sequence.resize", width: before.width, height: before.height };
    case "sequence.open":
      return { type: "sequence.open", sequenceId: before.id };
    case "track.remove": // a new track would come last, not where the old one was
    case "captions.place":
    case "template.place":
    case "text.place":
    case "bin.create":
    case "item.move":
    case "item.rename":
    case "media.import":
    case "sequence.create":
    case "sequence.duplicate":
    case "sequence.setInOut":
    case "sequence.export":
    case "asset.place": // as for a graphic
    case "graphic.place": // the new clip has an id only Premiere knows; use the checkpoint
    case "graphic.remove": // which graphic it was is the bridge's knowledge, not this module's; use the checkpoint
    case "clip.split": // putting it back would mean removing a clip; use the checkpoint
    case "effect.remove": // the effect's settings and keyframes cannot be rebuilt in one step; use the checkpoint
    case "clip.remove": // the clip's effects and links cannot be rebuilt from a snapshot; use the checkpoint
      return null;
  }
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-3 * Math.max(1, Math.abs(a), Math.abs(b));

function sameValue(a: ParamValue | null, b: ParamValue | null): boolean {
  if (typeof a === "number" && typeof b === "number") return close(a, b);
  if (Array.isArray(a) && Array.isArray(b)) return close(a[0], b[0]) && close(a[1], b[1]);
  if (typeof a === "string" && typeof b === "string") return a.toLowerCase() === b.toLowerCase();
  return a === b;
}

function compareKeyframes(label: string, want: Keyframe[], got: Keyframe[], tolerance: number, out: string[]): void {
  if (want.length !== got.length) return void out.push(`${label} has ${got.length} keyframe${got.length === 1 ? "" : "s"}, expected ${want.length}.`);
  const off = want.findIndex((key, i) => Math.abs(key.time - got[i]!.time) > tolerance || !sameValue(key.value, got[i]!.value) || (key.interpolation === "hold") !== (got[i]!.interpolation === "hold"));
  if (off >= 0) out.push(`${label}: keyframe ${off + 1} is not where or what was asked for.`);
}

/**
 * Effects are compared by what the prediction can know. A predicted effect with no parameters
 * (one that was just added) is checked by its identity only.
 */
function compareEffects(want: Effect[], got: Effect[], tolerance: number, out: string[]): void {
  if (want.length !== got.length) return void out.push(`The clip has ${got.length} effect${got.length === 1 ? "" : "s"}, expected ${want.length}.`);
  want.forEach((effect, i) => {
    const actual = got[i]!;
    // One that was just added may have been named by the name Premiere shows, which is all some lists give.
    if (effect.matchName !== actual.matchName && !(effect.params.length === 0 && effect.matchName === actual.name)) return void out.push(`Effect ${i + 1} is "${actual.name}", expected "${effect.name}".`);
    for (const param of effect.params) {
      const found = actual.params.find((p) => p.index === param.index);
      const label = `"${param.name}" of "${actual.name}"`;
      if (!found) out.push(`${label} could not be read back.`);
      else {
        // Once a setting is animated, its single value is only what it is at the playhead.
        if (param.keyframes.length === 0 && !sameValue(param.value, found.value)) out.push(`${label} is ${JSON.stringify(found.value)}, expected ${JSON.stringify(param.value)}.`);
        compareKeyframes(label, param.keyframes, found.keyframes, tolerance, out);
      }
    }
  });
}

function compareTransition(where: string, want: Transition | undefined, got: Transition | undefined, tolerance: number, out: string[]): void {
  if (!want && !got) return;
  if (!want) return void out.push(`There is a transition at the ${where} of the clip that was not expected.`);
  if (!got) return void out.push(`There is no transition at the ${where} of the clip.`);
  if (want.matchName !== got.matchName && want.matchName !== got.name) out.push(`The transition at the ${where} is "${got.name}", expected "${want.name}".`);
  if (Math.abs(want.duration - got.duration) > tolerance) out.push(`The transition at the ${where} lasts ${got.duration.toFixed(2)} s, expected ${want.duration.toFixed(2)} s.`);
}

/**
 * Compares what Premiere actually did with what was predicted. Returns human-readable
 * mismatches; an empty list means verified. `actualClipId` is the clip's id in `actual`,
 * which may differ from the id the operation named.
 */
export function verify(op: Operation, expected: SequenceSnapshot, actual: SequenceSnapshot, actualClipId?: string): string[] {
  const mismatches: string[] = [];
  const tolerance = 0.5 / actual.frameRate + 1e-4;
  const timecode = (t: number) => formatTimecode(t, actual.frameRate);
  if (op.type === "marker.add" || op.type === "marker.remove") {
    const present = actual.markers.some((m) => sameMarker(m, op.name, op.start));
    if (op.type === "marker.add" && !present) mismatches.push("The marker was not added.");
    if (op.type === "marker.remove" && present) mismatches.push("The marker is still there.");
    return mismatches;
  }
  if (op.type === "track.setMuted") {
    const track = (op.trackKind === "video" ? actual.videoTracks : actual.audioTracks).find((t) => t.index === op.trackIndex);
    if (!track) return ["The track could not be found after the change."];
    if (track.muted !== op.muted) mismatches.push(`${track.name} is ${track.muted ? "muted" : "not muted"}, expected ${op.muted ? "muted" : "not muted"}.`);
    return mismatches;
  }
  if (op.type === "graphic.place" || op.type === "asset.place") {
    // The new clip has an id only Premiere knows, so it is found by where it should be.
    const tracks = op.type === "asset.place" && op.mediaKind === "audio" ? actual.audioTracks : actual.videoTracks;
    const placed = tracks.find((t) => t.index === op.trackIndex)?.clips.find((c) => Math.abs(c.start - op.start) <= tolerance && (actualClipId === undefined || c.id === actualClipId));
    if (!placed) return [`There is no new clip at ${timecode(op.start)} on track ${op.trackIndex + 1}.`];
    if (Math.abs(placed.end - (op.start + (op.duration ?? 0))) > tolerance) mismatches.push(`End is ${timecode(placed.end)}, expected ${timecode(op.start + (op.duration ?? 0))}.`);
    if (placed.mediaPath !== undefined && op.file !== undefined && placed.mediaPath !== op.file) mismatches.push("The new clip shows a different file than the one that was placed.");
    return mismatches;
  }
  if (op.type === "text.place") {
    const placed = actual.videoTracks.find((t) => t.index === op.trackIndex)?.clips.find((c) => Math.abs(c.start - op.start) <= tolerance);
    if (!placed) return [`There is no new text at ${timecode(op.start)} on track ${op.trackIndex + 1}.`];
    return Math.abs(placed.end - op.start - op.duration) > tolerance ? [`End is ${timecode(placed.end)}, expected ${timecode(op.start + op.duration)}.`] : [];
  }
  if (op.type === "template.place") {
    const placed = actual.videoTracks.find((t) => t.index === op.trackIndex)?.clips.some((c) => Math.abs(c.start - op.start) <= tolerance);
    return placed ? [] : [`There is no new clip at ${timecode(op.start)} on track ${op.trackIndex + 1}.`];
  }
  if (op.type === "track.add" || op.type === "track.remove") {
    const list = (sequence: SequenceSnapshot) => (op.trackKind === "video" ? sequence.videoTracks : sequence.audioTracks).length;
    return list(actual) === list(expected) ? [] : [`There are ${list(actual)} ${op.trackKind} tracks, expected ${list(expected)}.`];
  }
  if (op.type === "track.rename") {
    const track = (op.trackKind === "video" ? actual.videoTracks : actual.audioTracks).find((t) => t.index === op.trackIndex);
    return track?.name === op.name ? [] : [`The track is named "${track?.name ?? ""}", expected "${op.name}".`];
  }
  if (op.type === "sequence.rename") return actual.name === op.name ? [] : [`The sequence is named "${actual.name}", expected "${op.name}".`];
  if (op.type === "sequence.resize") return actual.width === op.width && actual.height === op.height ? [] : [`The picture is ${actual.width} × ${actual.height}, expected ${op.width} × ${op.height}.`];
  // Checked where it was carried out: nothing of it can be seen in the sequence.
  if (!("clipId" in op)) return mismatches;
  const got = locateClip(actual, actualClipId ?? op.clipId);
  if (op.type === "clip.remove" || op.type === "graphic.remove") {
    if (got) mismatches.push("The clip is still on the timeline.");
    return mismatches;
  }
  const want = locateClip(expected, op.clipId);
  if (!want) return ["Internal error: the predicted clip is missing."];
  if (!got) return ["The clip could not be found after the change."];
  const compare = (label: string, a: number, b: number) => {
    if (Math.abs(a - b) > tolerance) mismatches.push(`${label} is ${timecode(b)}, expected ${timecode(a)}.`);
  };
  const compareClip = (a: Clip, b: Clip) => {
    compare("Start", a.start, b.start);
    compare("End", a.end, b.end);
    compare("Source in point", a.sourceIn, b.sourceIn);
    compare("Source out point", a.sourceOut, b.sourceOut);
    if (a.disabled !== b.disabled) mismatches.push(`The clip is ${b.disabled ? "disabled" : "enabled"}, expected ${a.disabled ? "disabled" : "enabled"}.`);
    compareEffects(a.effects ?? [], b.effects ?? [], tolerance, mismatches);
    compareTransition("start", a.transitionIn, b.transitionIn, tolerance, mismatches);
    compareTransition("end", a.transitionOut, b.transitionOut, tolerance, mismatches);
  };
  compareClip(want.clip, got.clip);
  if (op.type === "clip.setSpeed") {
    if (!close(want.clip.speed, got.clip.speed)) mismatches.push(`The speed is ${Math.round(got.clip.speed * 100)}%, expected ${Math.round(want.clip.speed * 100)}%.`);
    if (want.clip.reversed !== got.clip.reversed) mismatches.push(`The clip plays ${got.clip.reversed ? "backwards" : "forwards"}, expected ${want.clip.reversed ? "backwards" : "forwards"}.`);
  }
  if (want.track.index !== got.track.index || want.kind !== got.kind) mismatches.push(`The clip is on ${got.track.name}, expected ${want.track.name}.`);
  if (op.type === "clip.rename" && got.clip.name !== op.name) mismatches.push(`The clip is named "${got.clip.name}", expected "${op.name}".`);
  if (op.type === "clip.split") {
    // The second piece has an id only Premiere knows, so it is found by where it should be.
    const predicted = want.track.clips.find((c) => c.id !== want.clip.id && Math.abs(c.start - op.at) < EPSILON);
    const second = got.track.clips.find((c) => c.id !== got.clip.id && Math.abs(c.start - op.at) <= tolerance);
    if (!predicted) mismatches.push("Internal error: the predicted second piece is missing.");
    else if (!second) mismatches.push(`There is no second piece starting at ${timecode(op.at)}.`);
    else {
      const before = mismatches.length;
      compareClip(predicted, second);
      for (let i = before; i < mismatches.length; i++) mismatches[i] = `Second piece: ${mismatches[i]}`;
    }
  }
  return mismatches;
}

/** One sentence a person can read, e.g. `Move "Intro.mp4" on V1 from 00:00:02:00 to 00:00:05:00`. */
export function describeOperation(op: Operation, sequence: SequenceSnapshot | null, displayName: (matchName: string) => string | undefined = () => undefined): string {
  const named = (matchName: string) => `"${displayName(matchName) ?? matchName}"`;
  const fps = sequence?.frameRate ?? 30;
  const tc = (t: number) => formatTimecode(t, fps);
  if (op.type === "marker.add") return `Add marker "${op.name}" at ${tc(op.start)}`;
  if (op.type === "marker.remove") return `Remove marker "${op.name}" at ${tc(op.start)}`;
  if (op.type === "track.setMuted") {
    const track = sequence ? (op.trackKind === "video" ? sequence.videoTracks : sequence.audioTracks).find((t) => t.index === op.trackIndex) : null;
    return `${op.muted ? "Mute" : "Unmute"} ${track?.name ?? `${op.trackKind} track ${op.trackIndex + 1}`}`;
  }
  if (op.type === "graphic.place") {
    const track = sequence?.videoTracks.find((t) => t.index === op.trackIndex);
    return `Put the graphic "${op.name ?? op.graphicId}" on ${track?.name ?? `video track ${op.trackIndex + 1}`} at ${tc(op.start)}${op.duration ? ` (${Math.round(op.duration * 100) / 100} s)` : ""}`;
  }
  if (op.type === "asset.place") {
    const audio = op.mediaKind === "audio";
    const track = (audio ? sequence?.audioTracks : sequence?.videoTracks)?.find((t) => t.index === op.trackIndex);
    return `Put "${op.name ?? op.assetId}" from the library on ${track?.name ?? `track ${op.trackIndex + 1}`} at ${tc(op.start)}${op.duration ? ` (${Math.round(op.duration * 100) / 100} s)` : ""}`;
  }
  if (!("clipId" in op)) return describeWider(op, sequence, tc);
  const found = sequence ? locateClip(sequence, op.clipId) : null;
  const who = found ? `"${found.clip.name}" on ${found.track.name}` : "a clip that is no longer on the timeline";
  const effectAt = (i: number) => found?.clip.effects?.[i] ?? null;
  const paramAt = (e: number, p: number) => effectAt(e)?.params.find((param) => param.index === p) ?? null;
  const show = (value: ParamValue) => (Array.isArray(value) ? `(${value.map((n) => Math.round(n * 1000) / 1000).join(", ")})` : typeof value === "number" ? String(Math.round(value * 1000) / 1000) : typeof value === "boolean" ? (value ? "on" : "off") : value);
  switch (op.type) {
    case "clip.move": {
      const target = found && op.trackIndex !== undefined && op.trackIndex !== found.track.index ? found.tracks.find((t) => t.index === op.trackIndex) : null;
      return `Move ${who}${found ? ` from ${tc(found.clip.start)}` : ""} to ${tc(op.start)}${target ? ` on ${target.name}` : ""}`;
    }
    case "clip.trim":
      return `Trim ${who} to ${tc(op.start)} – ${tc(op.end)}${found ? ` (was ${tc(found.clip.start)} – ${tc(found.clip.end)})` : ""}`;
    case "clip.remove":
      // the place and length are named too, so a clip cannot pass for another one by its name alone
      return `Remove ${who}${found ? ` (${tc(found.clip.start)} – ${tc(found.clip.end)})` : ""}`;
    case "graphic.remove":
      return `Take the graphic ${who} off the timeline`;
    case "clip.setDisabled":
      return `${op.disabled ? "Disable" : "Enable"} ${who}`;
    case "clip.setSpeed":
      return `Play ${who} at ${Math.round(op.speed * 100)}% speed${op.reversed ? ", backwards" : ""}`;
    case "clip.split":
      return `Cut ${who} in two at ${tc(op.at)}`;
    case "clip.rename":
      return `Rename ${who} to "${op.name}"`;
    case "effect.add":
      return `Add the effect ${named(op.matchName)} to ${who}`;
    case "effect.remove":
      return `Remove ${effectAt(op.effectIndex) ? `"${effectAt(op.effectIndex)!.name}"` : "an effect"} from ${who}`;
    case "effect.setParam": {
      const param = paramAt(op.effectIndex, op.paramIndex);
      const was = param && param.value !== null ? ` (was ${show(param.value)})` : "";
      return `Set ${param ? `${effectAt(op.effectIndex)!.name} › ${param.name}` : "a setting"} of ${who} to ${show(op.value)}${was}`;
    }
    case "effect.setKeyframes": {
      const param = paramAt(op.effectIndex, op.paramIndex);
      const what = param ? `${effectAt(op.effectIndex)!.name} › ${param.name}` : "a setting";
      if (op.keyframes.length === 0) return `Stop animating ${what} of ${who}`;
      const keys = [...op.keyframes].sort((a, b) => a.time - b.time);
      const first = keys[0]!;
      const last = keys[keys.length - 1]!;
      return keys.length === 1
        ? `Set a keyframe on ${what} of ${who} at ${tc(first.time)}`
        : `Animate ${what} of ${who} from ${show(first.value)} at ${tc(first.time)} to ${show(last.value)} at ${tc(last.time)}${keys.length > 2 ? ` (${keys.length} keyframes)` : ""}`;
    }
    case "transition.add":
      return `Add the transition ${named(op.matchName)} (${Math.round(op.duration * 100) / 100} s) at the ${op.edge} of ${who}`;
    case "transition.remove": {
      const transition = found?.clip[transitionKey(op.edge)];
      return `Remove the transition${transition ? ` "${transition.name}"` : ""} at the ${op.edge} of ${who}`;
    }
  }
}

type Wider = Exclude<Operation, { clipId: string } | { type: "marker.add" | "marker.remove" | "track.setMuted" | "graphic.place" | "asset.place" }>;

function describeWider(op: Wider, sequence: SequenceSnapshot | null, tc: (t: number) => string): string {
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const track = (kind: "video" | "audio", index: number) => (kind === "video" ? sequence?.videoTracks : sequence?.audioTracks)?.find((t) => t.index === index)?.name ?? `${kind} track ${index + 1}`;
  const fileName = (file: string | undefined, ref: string) => file?.split(/[\\/]/).pop() ?? ref;
  switch (op.type) {
    case "clips.link":
      return `${op.linked ? "Link" : "Unlink"} ${count(op.clipIds.length, "clip")}`;
    case "track.add":
      return `Add ${count(op.count, `${op.trackKind} track`)}`;
    case "track.remove":
      return `Remove the empty track ${track(op.trackKind, op.trackIndex)}`;
    case "track.rename":
      return `Rename the track ${track(op.trackKind, op.trackIndex)} to "${op.name}"`;
    case "track.setLocked":
      return `${op.locked ? "Lock" : "Unlock"} ${track(op.trackKind, op.trackIndex)}`;
    case "captions.place":
      return `Add "${fileName(op.file, op.ref)}" as a caption track at ${tc(op.start)}`;
    case "template.place":
      return `Put the template "${fileName(op.file, op.ref)}" on ${track("video", op.trackIndex)} at ${tc(op.start)}`;
    case "text.place":
      return `${op.replaceClipId !== undefined ? "Change the text to" : "Write"} "${op.text.replace(/\s+/g, " ").slice(0, 60)}" on ${track("video", op.trackIndex)} at ${tc(op.start)} (${Math.round(op.duration * 100) / 100} s)`;
    case "bin.create":
      return `Create the bin "${op.name}"`;
    case "item.move":
      return `Move ${count(op.itemIds.length, "project item")} to another bin`;
    case "item.rename":
      return `Rename a project item to "${op.name}"`;
    case "media.import":
      return `Import ${op.files?.length === 1 ? `"${fileName(op.files[0], op.refs[0]!)}"` : count(op.refs.length, "file")} into the project`;
    case "sequence.create":
      return `Create the sequence "${op.name}"${op.width && op.height ? ` (${op.width} × ${op.height})` : ""}`;
    case "sequence.duplicate":
      return `Copy the sequence as "${op.name}"`;
    case "sequence.open":
      return "Open another sequence";
    case "sequence.rename":
      return `Rename the sequence to "${op.name}"`;
    case "sequence.resize":
      return `Set the sequence to ${op.width} × ${op.height}`;
    case "sequence.setInOut":
      return op.in === null && op.out === null ? "Clear the in and out points" : `Set the in and out points${op.in !== null ? ` from ${tc(op.in)}` : ""}${op.out !== null ? ` to ${tc(op.out)}` : ""}`;
    case "sequence.export":
      return `Export the sequence as "${op.fileName}"`;
  }
}

/** Names of the clips, tracks or markers an operation touches, for the activity history. */
export function affectedBy(op: Operation, sequence: SequenceSnapshot | null): string[] {
  if (op.type === "marker.add" || op.type === "marker.remove") return [`marker "${op.name}"`];
  if (op.type === "track.setMuted") return [`${op.trackKind} track ${op.trackIndex + 1}`];
  if (op.type === "graphic.place") return [`graphic "${op.name ?? op.graphicId}"`];
  if (op.type === "asset.place") return [`asset "${op.name ?? op.assetId}"`];
  if (op.type === "track.add" || op.type === "track.remove" || op.type === "track.rename" || op.type === "track.setLocked") return [`${op.trackKind} tracks`];
  if (!("clipId" in op)) return [op.type.startsWith("sequence.") ? "sequence" : "project"];
  const found = sequence ? locateClip(sequence, op.clipId) : null;
  return found ? [`${found.clip.name} (${found.track.name})`] : [];
}

export interface PlanStep {
  id: string;
  operation: Operation;
  dependsOn: string[];
}

export interface PlanCheck {
  /** operation id → why it cannot run */
  issues: Record<string, string>;
  /** predicted sequence after every valid step */
  result: SequenceSnapshot;
}

/** Simulates the steps in order. A step that cannot run is reported and skipped; later steps are still checked. */
export function checkPlan(sequence: SequenceSnapshot, steps: PlanStep[]): PlanCheck {
  const issues: Record<string, string> = {};
  let current = sequence;
  for (const step of steps) {
    const blockedBy = step.dependsOn.find((id) => issues[id] !== undefined || !steps.some((s) => s.id === id));
    if (blockedBy !== undefined) {
      issues[step.id] = "It depends on a step that cannot run.";
      continue;
    }
    try {
      current = simulate(current, step.operation);
    } catch (error) {
      issues[step.id] = error instanceof OperationError ? error.message : "It could not be checked.";
    }
  }
  return { issues, result: current };
}

/** Steps that touch the same clip must run in order, so a later one depends on the earlier ones. */
export function withImpliedDependencies(steps: PlanStep[]): PlanStep[] {
  return steps.map((step, index) => {
    const target = "clipId" in step.operation ? step.operation.clipId : null;
    const implied = target === null ? [] : steps.slice(0, index).filter((s) => "clipId" in s.operation && s.operation.clipId === target).map((s) => s.id);
    return { ...step, dependsOn: [...new Set([...step.dependsOn, ...implied])] };
  });
}

/** For "approve selected": the dependencies of the chosen steps that were left out. */
export function missingDependencies(steps: PlanStep[], selected: string[]): string[] {
  const chosen = new Set(selected);
  const missing = new Set<string>();
  for (const step of steps) {
    if (!chosen.has(step.id)) continue;
    for (const dependency of step.dependsOn) if (!chosen.has(dependency)) missing.add(dependency);
  }
  return [...missing];
}
