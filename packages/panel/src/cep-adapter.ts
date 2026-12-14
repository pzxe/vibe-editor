// PremiereAdapter for the CEP panel: turns the protocol's operations into the few requests that
// cep/host.jsx answers inside Premiere.
//
// STATUS: UNVERIFIED IN PREMIERE, like adapter.ts. It passes tests against a stand-in for
// ExtendScript (test/fake-extendscript.ts), which encodes our reading of the scripting guide.
//
// Some things only Premiere's undocumented inner interface (QE) can do: adding and removing
// effects and transitions, speed, tracks. They are listed in INTERNAL; the bridge leaves them out
// when the person has switched that interface off, and this adapter refuses them then as well.
import type { ApplyOptions, PremiereAdapter, SnapshotBody } from "@vibe/executor-core";
import { expandKeyframes, textKeys } from "@vibe/protocol";
import { ProjectListingSchema } from "@vibe/protocol";
import type { Capabilities, Checkpoint, Clip, Effect, HostInfo, Keyframe, Operation, ProjectListing, Track, Transition } from "@vibe/protocol";
import { INTRINSIC } from "./intrinsic.ts";

type Kind = "video" | "audio";

/** Asks host.jsx for something. Rejects with Premiere's own words when it fails. */
export type AskPremiere = (name: string, ...args: unknown[]) => Promise<unknown>;

/** How host.jsx finds a clip: ExtendScript gives no lasting id, so a clip is named by its place. */
interface Address {
  kind: Kind;
  track: number;
  start: string;
  end: string;
}

interface RawParam {
  index: number;
  name: string;
  type: "number" | "boolean" | "point" | "other";
  value: number | boolean | [number, number] | null;
  varying: boolean;
  keys: Array<{ at: number; value: number | [number, number] }>;
}
interface RawClip {
  name: string;
  start: number;
  end: number;
  startTicks: string;
  endTicks: string;
  sourceIn: number;
  sourceOut: number;
  speed: number;
  reversed: boolean;
  disabled: boolean;
  selected: boolean;
  adjustment: boolean;
  file: string;
  effects?: Array<{ matchName: string; name: string; params: RawParam[] }>;
}
interface RawTrack {
  index: number;
  name: string;
  muted: boolean;
  clips: RawClip[];
  transitions: Array<{ name: string; matchName: string; start: number; end: number }>;
}
interface RawRead {
  project: string;
  sequence: {
    id: string;
    name: string;
    ticksPerFrame: number;
    width: number;
    height: number;
    duration: number;
    video: RawTrack[];
    audio: RawTrack[];
    markers: Array<{ name: string; start: number; end: number; type: string }>;
  } | null;
}

const TICKS_PER_SECOND = 254016000000;
/** As in adapter.ts: above this many clips, effects are read for selected clips only. */
const EFFECT_READ_LIMIT = 400;
/** Premiere stands still while a script runs, so the timeline is looked at less often the longer that takes. */
const CHANGE_POLL_MS = 1500;
const POLL_SHARE = 20;
const MODE = { linear: 0, hold: 4, bezier: 5 } as const;

const FEATURES: Record<string, boolean> = {
  "project.read": true,
  "project.import": true,
  "project.organise": true,
  "sequence.read": true,
  "sequence.clone": true,
  "sequence.manage": true,
  "clip.insert": false,
  "clip.overwrite": true,
  "clip.remove": true,
  "clip.move": true,
  "clip.trim": true,
  "clip.disable": true,
  "plan.execute": true,
  "clip.split": true, // through the inner interface only where the documented way would lose something
  "clip.rename": true,
  "clip.link": true,
  "graphic.place": true,
  "asset.place": true,
  "track.mute": true,
  "effects.read": true,
  "effects.params": true,
  "effects.keyframes": true,
  "graphics.createText": true,
  "mogrt.insert": true,
  "captions.write": true,
  markers: true,
  "export.sequence": true,
};

/** What rests on the undocumented interface. */
const INTERNAL = ["clip.razor", "clip.speed", "track.manage", "effects.video", "effects.remove", "effects.audio", "transitions.video", "transitions.audio", "export.frame", "playback.control"];

/** At most this many project items are listed. */
const PROJECT_LIMIT = 3000;

const idOf = (at: Address) => `${at.kind === "video" ? "V" : "A"}${at.track}:${at.start}:${at.end}`;

export class CepPremiereAdapter implements PremiereAdapter {
  private readonly ask: AskPremiere;
  private readonly version: string;
  private known = new Map<string, { at: Address; clip: Clip }>();
  private frameRate = 30;
  private writing = false;
  private catalog: Capabilities["catalog"];
  private appFolder = "";
  private inner = false;
  /**
   * How the keyframes this panel set were set. ExtendScript cannot say how a keyframe eases, so
   * any other one is reported as "bezier": a curve nobody can read, which is what it may be.
   */
  private readonly eased = new Map<string, Keyframe["interpolation"]>();

  constructor(ask: AskPremiere, version: string) {
    this.ask = ask;
    this.version = version;
  }

  host(): HostInfo {
    return { app: "premierepro", version: this.version };
  }

  /** Asks Premiere once what it has to offer. Without it, only the documented things are announced. */
  async prepare(): Promise<void> {
    try {
      this.appFolder = ((await this.ask("about")) as { folder: string }).folder.slice(0, 2048);
    } catch {
      /* only finding export presets needs it */
    }
    try {
      const lists = (await this.ask("inner_catalog")) as Record<"effects" | "transitions" | "audioEffects" | "audioTransitions", string[]>;
      const named = (list: string[]) => [...new Set(list)].filter((name) => name.length > 0 && name.length <= 256).map((name) => ({ matchName: name, name }));
      this.catalog = { effects: named(lists.effects), transitions: named(lists.transitions), audioEffects: named(lists.audioEffects), audioTransitions: named(lists.audioTransitions) };
      this.inner = true;
    } catch {
      this.inner = false;
    }
  }

  capabilities(): Capabilities {
    return {
      simulated: false,
      features: { ...FEATURES, ...Object.fromEntries(INTERNAL.map((name) => [name, this.inner])) },
      ...(this.catalog ? { catalog: this.catalog } : {}),
      ...(this.inner ? { internal: INTERNAL } : {}),
      ...(this.appFolder ? { appFolder: this.appFolder } : {}),
    };
  }

  async readProject(): Promise<ProjectListing> {
    const raw = (await this.ask("project", PROJECT_LIMIT)) as ProjectListing;
    const short = <T extends { name: string }>(one: T): T => ({ ...one, name: one.name.slice(0, 512) });
    return ProjectListingSchema.parse({ ...raw, items: raw.items.map(short), sequences: raw.sequences.map(short) });
  }

  async writeFrame(seconds: number, file: string): Promise<void> {
    await this.ask("inner_frame", seconds, file);
  }

  async setPlaying(playing: boolean): Promise<void> {
    await this.ask("inner_play", playing);
  }

  // ---------------------------------------------------------------- reading

  async readSnapshot(): Promise<SnapshotBody> {
    const { project, sequence } = (await this.ask("read", { effectLimit: EFFECT_READ_LIMIT })) as RawRead;
    const known = new Map<string, { at: Address; clip: Clip }>();
    if (!sequence) {
      this.known = known;
      return { project: { name: project }, sequence: null };
    }
    this.frameRate = sequence.ticksPerFrame > 0 ? TICKS_PER_SECOND / sequence.ticksPerFrame : 30;
    const tracks = (raw: RawTrack[], kind: Kind): Track[] =>
      raw.map((track) => {
        const clips: Clip[] = [];
        for (const item of track.clips) {
          const at: Address = { kind, track: track.index, start: item.startTicks, end: item.endTicks };
          const id = idOf(at);
          if (known.has(id)) continue;
          const clip: Clip = {
            id,
            name: item.name.slice(0, 512),
            start: Math.max(0, item.start),
            end: Math.max(0, item.end),
            sourceIn: Math.max(0, item.sourceIn),
            sourceOut: Math.max(0, item.sourceOut),
            speed: item.speed > 0 ? item.speed : 1,
            reversed: item.reversed,
            disabled: item.disabled,
            selected: item.selected,
            kind: kind === "audio" ? "audio" : item.adjustment ? "adjustment" : "video",
            ...(item.file && item.file.length <= 2048 ? { mediaPath: item.file } : {}),
          };
          if (item.effects) clip.effects = item.effects.map((effect, e): Effect => this.effect(clip, effect, e));
          known.set(id, { at, clip });
          clips.push(clip);
        }
        this.attachTransitions(clips, track.transitions);
        return { index: track.index, name: (track.name || `${kind === "video" ? "V" : "A"}${track.index + 1}`).slice(0, 512), muted: track.muted, clips };
      });
    const snapshot = {
      id: sequence.id,
      name: sequence.name.slice(0, 512),
      frameRate: this.frameRate,
      width: Math.max(1, Math.round(sequence.width)),
      height: Math.max(1, Math.round(sequence.height)),
      duration: Math.max(0, sequence.duration),
      videoTracks: tracks(sequence.video, "video"),
      audioTracks: tracks(sequence.audio, "audio"),
      markers: sequence.markers.map((m) => ({ name: m.name.slice(0, 512), start: Math.max(0, m.start), duration: Math.max(0, m.end - m.start), type: m.type.slice(0, 64) })),
    };
    this.known = known;
    return { project: { name: project }, sequence: snapshot };
  }

  private easeKey(clip: Clip, effect: number, param: number, sourceSeconds: number): string {
    return `${clip.mediaPath ?? clip.name}|${effect}|${param}|${sourceSeconds.toFixed(2)}`;
  }

  private effect(clip: Clip, raw: { matchName: string; name: string; params: RawParam[] }, index: number): Effect {
    return {
      matchName: (raw.matchName || `component-${index}`).slice(0, 256),
      name: (raw.name || raw.matchName).slice(0, 512),
      intrinsic: INTRINSIC.has(raw.matchName),
      params: raw.params.map((param) => ({
        index: param.index,
        name: (param.name || `Parameter ${param.index + 1}`).slice(0, 512),
        type: param.type,
        value: param.value,
        keyframes: param.keys
          .map((key) => ({ time: this.fromKeyTime(clip, key.at), value: key.value, interpolation: this.eased.get(this.easeKey(clip, index, param.index, key.at)) ?? ("bezier" as const) }))
          .sort((a, b) => a.time - b.time),
      })),
    };
  }

  private attachTransitions(clips: Clip[], transitions: RawTrack["transitions"]): void {
    const tolerance = 0.5 / this.frameRate + 1e-4;
    for (const raw of transitions) {
      const transition: Transition = { matchName: (raw.matchName || raw.name || "transition").slice(0, 256), name: (raw.name || raw.matchName).slice(0, 512), duration: Math.max(0, raw.end - raw.start) };
      const on = (edge: number) => raw.start < edge - tolerance && raw.end > edge + tolerance;
      for (const clip of clips) {
        if (Math.abs(raw.start - clip.start) <= tolerance || on(clip.start)) clip.transitionIn = transition;
        if (Math.abs(raw.end - clip.end) <= tolerance || on(clip.end)) clip.transitionOut = transition;
      }
    }
  }

  // UNVERIFIED, as in adapter.ts: that keyframe positions are in the clip's source time.
  private toKeyTime(clip: Clip, timelineSeconds: number): number {
    return clip.sourceIn + (timelineSeconds - clip.start) * clip.speed;
  }
  private fromKeyTime(clip: Clip, keySeconds: number): number {
    return Math.max(0, clip.start + (keySeconds - clip.sourceIn) / clip.speed);
  }

  async getPlayhead(): Promise<number> {
    return Math.max(0, Number(await this.ask("playhead")));
  }

  async setPlayhead(seconds: number): Promise<void> {
    await this.ask("setPlayhead", seconds);
  }

  async setSelection(clipIds: string[]): Promise<void> {
    await this.ask("select", clipIds.map((id) => this.mustKnow(id).at));
  }

  private mustKnow(clipId: string): { at: Address; clip: Clip } {
    const entry = this.known.get(clipId);
    if (!entry) throw new Error("That clip is no longer on the timeline.");
    return entry;
  }

  // ---------------------------------------------------------------- changing the project

  async apply(op: Operation, options: ApplyOptions = { internal: true }): Promise<{ clipId?: string }> {
    this.writing = true;
    try {
      return await this.applyTo(op, options.internal && this.inner);
    } finally {
      this.writing = false;
    }
  }

  private async moved(answer: Promise<unknown>): Promise<{ clipId: string }> {
    return { clipId: idOf((await answer) as Address) };
  }

  /** The documented way; where that refuses because something would be lost, the inner one when it may be used. */
  private async orInner(documented: () => Promise<{ clipId: string }>, inner: () => Promise<{ clipId: string }>, allowed: boolean): Promise<{ clipId: string }> {
    try {
      return await documented();
    } catch (error) {
      if (!allowed || !/nothing would be lost/.test(error instanceof Error ? error.message : "")) throw error;
      return inner();
    }
  }

  private async applyTo(op: Operation, inner: boolean): Promise<{ clipId?: string }> {
    const byInner = (name: string, ...args: unknown[]) => {
      if (!inner) throw new Error("That needs Premiere's inner interface, which is switched off in Settings or not there in this Premiere.");
      return this.ask(`inner_${name}`, ...args);
    };
    const intrinsic = Object.fromEntries([...INTRINSIC].map((name) => [name, true]));
    switch (op.type) {
      case "clip.move": {
        const { at } = this.mustKnow(op.clipId);
        const track = op.trackIndex ?? at.track;
        return this.orInner(
          () => this.moved(this.ask("move", at, op.start, track, intrinsic)),
          async () => {
            // The other track first, where this time is free in the plan's own check, then along it.
            const there = (await this.ask("inner_moveTrack", at, track)) as Address;
            return this.moved(this.ask("move", there, op.start, track, intrinsic));
          },
          inner,
        );
      }
      case "clip.trim":
        return this.moved(this.ask("trim", this.mustKnow(op.clipId).at, op.start, op.end));
      case "clip.split": {
        const { at } = this.mustKnow(op.clipId);
        const documented = () => this.moved(this.ask("split", at, op.at, intrinsic));
        if (!inner) return documented();
        // The razor first: it keeps every effect and sound channel, and needs no empty track to work on.
        try {
          return await this.moved(this.ask("inner_split", at, op.at));
        } catch (error) {
          // Only when it changed nothing. Anything else is for the person to see.
          if (!/razor did not cut|inner interface/.test(error instanceof Error ? error.message : "")) throw error;
          return documented();
        }
      }
      case "clip.remove":
      case "graphic.remove":
        await this.ask("remove", this.mustKnow(op.clipId).at);
        return {};
      case "clip.setDisabled":
        await this.ask("disable", this.mustKnow(op.clipId).at, op.disabled);
        return {};
      case "clip.rename":
        await this.ask("rename", this.mustKnow(op.clipId).at, op.name);
        return {};
      case "track.setMuted":
        await this.ask("mute", op.trackKind, op.trackIndex, op.muted);
        return {};
      case "effect.setParam":
        await this.ask("setParam", this.mustKnow(op.clipId).at, op.effectIndex, op.paramIndex, this.hostValue(op.value));
        return {};
      case "effect.setKeyframes": {
        const { at, clip } = this.mustKnow(op.clipId);
        const keys = expandKeyframes([...op.keyframes].sort((a, b) => a.time - b.time), this.frameRate).map((key) => ({ at: this.toKeyTime(clip, key.time), value: this.hostValue(key.value), interpolation: key.interpolation }));
        await this.ask("setKeys", at, op.effectIndex, op.paramIndex, keys.map((key) => ({ at: key.at, value: key.value, mode: MODE[key.interpolation] })));
        for (const key of keys) this.eased.set(this.easeKey(clip, op.effectIndex, op.paramIndex, key.at), key.interpolation);
        return {};
      }
      case "graphic.place":
      case "asset.place": {
        if (!op.file || !op.duration) throw new Error("There is no file to import.");
        const kind: Kind = op.type === "asset.place" && op.mediaKind === "audio" ? "audio" : "video";
        // Only a video from the library can bring sound along; graphics, pictures and sounds are one thing only.
        const both = op.type === "asset.place" && op.mediaKind === "video";
        return this.moved(this.ask("place", op.file, kind, op.trackIndex, op.start, op.duration, both));
      }
      case "marker.add":
        await this.ask("addMarker", op.name, op.markerType, op.start, op.duration);
        return {};
      case "marker.remove":
        await this.ask("removeMarker", op.name, op.start);
        return {};
      case "effect.add":
        await byInner("addEffect", this.mustKnow(op.clipId).at, op.matchName);
        return {};
      case "effect.remove":
        await byInner("removeEffect", this.mustKnow(op.clipId).at, op.effectIndex, op.matchName ?? "", intrinsic);
        return {};
      case "transition.add":
        await byInner("addTransition", this.mustKnow(op.clipId).at, op.edge, op.matchName, op.duration);
        return {};
      case "transition.remove":
        await byInner("removeTransition", this.mustKnow(op.clipId).at, op.edge);
        return {};
      case "clip.setSpeed":
        return this.moved(byInner("speed", this.mustKnow(op.clipId).at, op.speed, op.reversed));
      case "track.add":
        await byInner("addTracks", op.trackKind, op.count);
        return {};
      case "track.remove":
        await byInner("removeTrack", op.trackKind, op.trackIndex);
        return {};
      case "track.rename":
        await byInner("renameTrack", op.trackKind, op.trackIndex, op.name);
        return {};
      case "track.setLocked":
        await byInner("lockTrack", op.trackKind, op.trackIndex, op.locked);
        return {};
      case "clips.link":
        await this.ask("link", op.clipIds.map((id) => this.mustKnow(id).at), op.linked);
        return {};
      case "captions.place":
        await this.ask("captions", this.given(op.file), op.start);
        return {};
      case "template.place":
        await this.ask("template", this.given(op.file), op.trackIndex, op.start, op.texts ?? []);
        return {};
      case "text.place": {
        const old = op.replaceClipId !== undefined ? this.mustKnow(op.replaceClipId).at : null;
        const placed = (await this.ask("text", this.given(op.file), op.name ?? "Text", op.trackIndex, op.start, op.duration, old)) as { at: Address; from: number; motion: number; opacity: number };
        for (const { effect, param, keys } of textKeys(op.enter ?? "none", op.exit ?? "none", op.duration, op.style?.position)) {
          const index = placed[effect];
          if (index < 0) throw new Error("The text is on the timeline, but Premiere does not show its movement settings, so it does not move.");
          if (keys.length === 1) await this.ask("setParam", placed.at, index, param, keys[0]!.value);
          else await this.ask("setKeys", placed.at, index, param, expandKeyframes(keys, this.frameRate).map((key) => ({ at: placed.from + key.time, value: key.value, mode: MODE[key.interpolation] })));
        }
        return { clipId: idOf(placed.at) };
      }
      case "bin.create":
        await this.ask("createBin", op.name, op.parentId ?? null);
        return {};
      case "item.move":
        await this.ask("moveItems", op.itemIds, op.binId);
        return {};
      case "item.rename":
        await this.ask("renameItem", op.itemId, op.name);
        return {};
      case "media.import":
        await this.ask("importFiles", (op.files ?? []).map((file) => this.given(file)), op.binId ?? null);
        return {};
      case "sequence.create":
        await this.ask("createSequence", op.name, op.itemIds ?? [], op.width ?? null, op.height ?? null);
        return {};
      case "sequence.duplicate":
        await this.ask("duplicateSequence", op.name);
        return {};
      case "sequence.open":
        await this.ask("openSequence", op.sequenceId);
        return {};
      case "sequence.rename":
        await this.ask("renameSequence", op.name);
        return {};
      case "sequence.resize":
        await this.ask("resizeSequence", op.width, op.height);
        return {};
      case "sequence.setInOut":
        await this.ask("setInOut", op.in, op.out);
        return {};
      case "sequence.export":
        await this.ask("exportSequence", this.given(op.file), this.given(op.presetFile), op.range === "inOut");
        return {};
    }
  }

  private given(file: string | undefined): string {
    if (!file) throw new Error("There is no file for this.");
    return file;
  }

  private hostValue(value: unknown): number | boolean | [number, number] {
    if (typeof value === "number" || typeof value === "boolean") return value;
    if (Array.isArray(value) && value.length === 2) return [Number(value[0]), Number(value[1])];
    throw new Error("That kind of setting cannot be changed yet.");
  }

  // ---------------------------------------------------------------- checkpoints

  async createCheckpoint(label: string): Promise<Checkpoint> {
    this.writing = true;
    try {
      return (await this.ask("checkpoint", label)) as Checkpoint;
    } finally {
      this.writing = false;
    }
  }

  async restoreCheckpoint(checkpointId: string): Promise<void> {
    this.writing = true;
    try {
      await this.ask("restore", checkpointId);
    } finally {
      this.writing = false;
    }
  }

  // ---------------------------------------------------------------- noticing changes

  onChange(listener: () => void): () => void {
    let last = "";
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      const began = Date.now();
      if (!this.writing) {
        try {
          const now = String(await this.ask("fingerprint"));
          if (!stopped && last && now !== last) listener();
          last = now;
        } catch {
          // Becoming unreadable, and readable again, are changes too.
          if (!stopped && last && last !== "unreadable") listener();
          last = "unreadable";
        }
      }
      if (!stopped) timer = setTimeout(look, Math.max(CHANGE_POLL_MS, (Date.now() - began) * POLL_SHARE));
    };
    void look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }
}
