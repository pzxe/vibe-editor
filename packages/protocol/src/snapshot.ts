// A snapshot is the executor's read-only description of the active sequence at one moment.
// All times are seconds on the sequence timeline unless a field says "source".
import { z } from "zod";

const seconds = z.number().finite().nonnegative();
const name = z.string().max(512);

const finite = z.number().finite();
/** A number, an x/y pair, an on/off switch, or a colour written as #rrggbb. */
export const ParamValueSchema = z.union([finite, z.tuple([finite, finite]), z.boolean(), z.string().max(64)]);
export type ParamValue = z.infer<typeof ParamValueSchema>;

export const KeyframeSchema = z.object({
  /** timeline seconds */
  time: seconds,
  value: z.union([finite, z.tuple([finite, finite])]),
  /** how the value travels to the next keyframe */
  interpolation: z.enum(["linear", "bezier", "hold"]),
});
export type Keyframe = z.infer<typeof KeyframeSchema>;

export const EffectParamSchema = z.object({
  /** Premiere addresses parameters by position within the effect, so this is the handle edits use. */
  index: z.number().int().nonnegative().max(999),
  name,
  /** "other" = a kind of value Vibe Editor can show but not set (menus, curves, masks) */
  type: z.enum(["number", "point", "boolean", "color", "other"]),
  value: ParamValueSchema.nullable(),
  /** empty when the parameter does not change over time */
  keyframes: z.array(KeyframeSchema).max(5000),
  min: finite.optional(),
  max: finite.optional(),
});
export type EffectParam = z.infer<typeof EffectParamSchema>;

export const EffectSchema = z.object({
  /** Premiere's internal name for the effect; display names differ by language */
  matchName: z.string().min(1).max(256),
  name,
  /** Motion, Opacity and Volume belong to every clip and cannot be removed */
  intrinsic: z.boolean(),
  params: z.array(EffectParamSchema).max(300),
});
export type Effect = z.infer<typeof EffectSchema>;

export const TransitionSchema = z.object({ matchName: z.string().min(1).max(256), name, duration: seconds });
export type Transition = z.infer<typeof TransitionSchema>;

export const ClipSchema = z.object({
  /** Stable only within one snapshot version. Never reuse an id across versions. */
  id: z.string().min(1).max(256),
  name,
  start: seconds,
  end: seconds,
  /** source-media time shown at `start` */
  sourceIn: seconds,
  /** source-media time shown at `end` */
  sourceOut: seconds,
  /** 1 = normal speed. Read-only in current Premiere versions. */
  speed: z.number().finite().positive(),
  reversed: z.boolean(),
  disabled: z.boolean(),
  selected: z.boolean(),
  kind: z.enum(["video", "audio", "graphic", "adjustment"]),
  mediaPath: z.string().max(2048).optional(),
  /** In the order Premiere applies them. Left out when this Premiere's effects cannot be read. */
  effects: z.array(EffectSchema).max(100).optional(),
  /** a transition at the clip's first frame, and at its last */
  transitionIn: TransitionSchema.optional(),
  transitionOut: TransitionSchema.optional(),
});
export type Clip = z.infer<typeof ClipSchema>;

export const TrackSchema = z.object({
  index: z.number().int().nonnegative(),
  name,
  muted: z.boolean(),
  clips: z.array(ClipSchema).max(20_000),
});
export type Track = z.infer<typeof TrackSchema>;

export const MarkerSchema = z.object({
  name,
  start: seconds,
  duration: seconds,
  type: z.string().max(64),
});
export type Marker = z.infer<typeof MarkerSchema>;

export const SequenceSnapshotSchema = z.object({
  id: z.string().min(1).max(128),
  name,
  frameRate: z.number().finite().positive().max(1000),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  duration: seconds,
  videoTracks: z.array(TrackSchema).max(200),
  audioTracks: z.array(TrackSchema).max(200),
  markers: z.array(MarkerSchema).max(10_000),
});
export type SequenceSnapshot = z.infer<typeof SequenceSnapshotSchema>;

export const ProjectSnapshotSchema = z.object({
  /** Increases by one every time the executor re-reads the project. */
  version: z.number().int().nonnegative(),
  takenAt: z.string(),
  project: z.object({ name }),
  /** null when no sequence is open */
  sequence: SequenceSnapshotSchema.nullable(),
});
export type ProjectSnapshot = z.infer<typeof ProjectSnapshotSchema>;

/** What is in the project besides the open sequence: read on request, not with every snapshot. */
export const ProjectListingSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(256),
        name,
        kind: z.enum(["bin", "sequence", "media", "other"]),
        /** the bin it lies in; null at the top */
        binId: z.string().max(256).nullable(),
        file: z.string().max(2048).optional(),
        offline: z.boolean().optional(),
      }),
    )
    .max(5000),
  /** there were more than are listed */
  more: z.boolean(),
  sequences: z.array(z.object({ id: z.string().min(1).max(128), name, open: z.boolean() })).max(1000),
});
export type ProjectListing = z.infer<typeof ProjectListingSchema>;

export function allClips(sequence: SequenceSnapshot): Clip[] {
  return [...sequence.videoTracks, ...sequence.audioTracks].flatMap((track) => track.clips);
}
