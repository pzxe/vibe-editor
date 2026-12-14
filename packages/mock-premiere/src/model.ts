// In-memory stand-in for a Premiere project. Implements the same PremiereAdapter the real
// UXP executor will implement, plus a few "the user did something in Premiere" methods so
// that sync can be developed and tested.
import fs from "node:fs";
import type { PremiereAdapter, SnapshotBody } from "@vibe/executor-core";
import { expandKeyframes, shiftKeyframes, simulate } from "@vibe/protocol";
import type { Capabilities, Checkpoint, Clip, EffectParam, HostInfo, Operation, OperationType, ProjectListing, SequenceSnapshot, Track } from "@vibe/protocol";
import { SIMULATED_CATALOG, createEffect, intrinsicEffects, transitionName } from "./catalog.ts";

/** Mirrors docs/VIBE_API_CAPABILITIES.md for Premiere 26.5. */
export const FEATURES_26_5: Record<string, boolean> = {
  "project.read": true,
  "project.import": true,
  "sequence.read": true,
  "sequence.clone": true,
  "clip.insert": true,
  "clip.overwrite": true,
  "clip.remove": true,
  "clip.move": true,
  "clip.trim": true,
  "clip.disable": true,
  /** the executor can run approved plans, take checkpoints and roll back */
  "plan.execute": true,
  "clip.razor": false,
  /** cutting a clip by cloning it and trimming both copies; there is no razor in the 26.5 interface */
  "clip.split": true,
  "clip.rename": true,
  /** importing a rendered graphic and putting it on a video track, and taking it off again */
  "graphic.place": true,
  /** importing a library asset and putting it on a track */
  "asset.place": true,
  "clip.speed": false,
  "track.manage": false,
  "track.mute": true,
  "effects.read": true,
  "effects.params": true,
  "effects.video": true,
  "effects.remove": true,
  "effects.keyframes": true,
  "transitions.video": true,
  "transitions.audio": false,
  "graphics.createText": false,
  "mogrt.insert": true,
  "mogrt.text": false,
  "captions.write": false,
  markers: true,
  "export.frame": true,
  "export.sequence": true,
  transcript: true,
  "playback.control": false,
};

/** What the CEP panel announces, with Premiere's undocumented interface switched on. */
export const FEATURES_CEP: Record<string, boolean> = {
  ...FEATURES_26_5,
  ...Object.fromEntries(["clip.razor", "clip.speed", "clip.link", "track.manage", "effects.audio", "transitions.audio", "captions.write", "project.organise", "sequence.manage", "mogrt.text", "graphics.createText", "playback.control"].map((name) => [name, true])),
};
/** Of those, the ones that use that interface. */
export const INTERNAL_CEP = ["clip.razor", "clip.speed", "track.manage", "effects.video", "effects.remove", "effects.audio", "transitions.video", "transitions.audio", "export.frame", "playback.control"];

/** The smallest PNG there is: one grey dot, standing in for a frame of the sequence. */
const DOT = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==", "base64");

let nextId = 1;
const clip = (kind: Clip["kind"], name: string, start: number, end: number, sourceIn = 0): Clip => ({
  id: `clip-${nextId++}`,
  name,
  start,
  end,
  sourceIn,
  sourceOut: sourceIn + (end - start),
  speed: 1,
  reversed: false,
  disabled: false,
  selected: false,
  kind,
  effects: intrinsicEffects(kind === "audio" ? "audio" : "video"),
});

export function demoSequence(): SequenceSnapshot {
  const gameplay: Array<[string, number, number, number]> = [
    ["Gameplay intro.mp4", 0, 14, 3],
    ["Gameplay farm.mp4", 14, 52, 20],
    ["Gameplay farm.mp4", 52, 81.5, 75],
    ["Gameplay cave.mp4", 81.5, 110, 0],
    ["Outro.mp4", 110, 124, 0],
  ];
  const v1: Track = { index: 0, name: "V1", muted: false, clips: gameplay.map(([n, s, e, i]) => clip("video", n, s, e, i)) };
  const a1: Track = { index: 0, name: "A1", muted: false, clips: gameplay.map(([n, s, e, i]) => clip("audio", n, s, e, i)) };
  const v2: Track = {
    index: 1,
    name: "V2",
    muted: false,
    clips: [clip("graphic", "Carrot counter.mov", 16, 80), clip("video", "Reaction cam.mp4", 84, 96, 4)],
  };
  const v3: Track = { index: 2, name: "V3", muted: false, clips: [clip("graphic", "Title card.mogrt", 1, 6), clip("adjustment", "Adjustment Layer", 100, 124)] };
  const a2: Track = { index: 1, name: "A2", muted: false, clips: [clip("audio", "Music bed.wav", 0, 124)] };
  const a3: Track = { index: 2, name: "A3", muted: true, clips: [clip("audio", "Pop sfx.wav", 16, 16.6), clip("audio", "Explosion sfx.wav", 79.8, 81.4)] };
  return {
    id: "seq-demo",
    name: "Demo Sequence",
    frameRate: 30,
    width: 1920,
    height: 1080,
    duration: 124,
    videoTracks: [v1, v2, v3],
    audioTracks: [a1, a2, a3],
    markers: [
      { name: "Objective: 70 carrots", start: 15, duration: 0, type: "Comment" },
      { name: "Last carrot", start: 80, duration: 0, type: "Comment" },
    ],
  };
}

export interface SimulatedPremiereOptions {
  projectName?: string;
  version?: string;
  features?: Record<string, boolean>;
  /** features that use Premiere's undocumented interface, as a panel announces them */
  internal?: string[];
  /** where this Premiere pretends to be installed, for its export presets */
  appFolder?: string;
  sequence?: SequenceSnapshot | null;
  /**
   * Media files for clips, by clip name: what real Premiere reports as each clip's source file.
   * Without it the simulated clips have no footage to look at or listen to.
   */
  media?: Record<string, string>;
  /** artificial delay for reads, to mimic the cost of walking a real project */
  readDelayMs?: number;
  /** for tests: operations that throw, and operations that report success but do nothing */
  faults?: { fail?: OperationType[]; ignore?: OperationType[] };
}

export class SimulatedPremiere implements PremiereAdapter {
  private readonly version: string;
  private readonly features: Record<string, boolean>;
  private readonly internal: string[] | undefined;
  private readonly appFolder: string | undefined;
  readonly items: ProjectListing["items"] = [{ id: "root", name: "Simulated Project", kind: "bin", binId: null }];
  private others: SequenceSnapshot[] = [];
  playing = false;
  private readonly readDelayMs: number;
  private readonly projectName: string;
  private sequence: SequenceSnapshot | null;
  private playhead = 0;
  private listeners = new Set<() => void>();
  private playTimer: ReturnType<typeof setInterval> | null = null;
  private readonly faults: { fail?: OperationType[]; ignore?: OperationType[] };
  private checkpoints = new Map<string, { name: string; sequence: SequenceSnapshot }>();
  /** every project change made through apply(), for tests that prove nothing ran */
  appliedCount = 0;

  constructor(options: SimulatedPremiereOptions = {}) {
    this.version = options.version ?? "26.5.1";
    this.projectName = options.projectName ?? "Simulated Project";
    this.features = options.features ?? FEATURES_26_5;
    this.internal = options.internal;
    this.appFolder = options.appFolder;
    this.sequence = options.sequence === undefined ? demoSequence() : options.sequence;
    for (const clip of this.clips()) {
      const file = options.media?.[clip.name];
      if (file) clip.mediaPath = file;
    }
    this.readDelayMs = options.readDelayMs ?? 0;
    this.faults = options.faults ?? {};
  }

  // ---------- PremiereAdapter ----------

  host(): HostInfo {
    return { app: "premierepro-simulated", version: this.version, uxpVersion: "simulated" };
  }

  capabilities(): Capabilities {
    return { simulated: true, features: this.features, catalog: SIMULATED_CATALOG, ...(this.internal ? { internal: this.internal } : {}), ...(this.appFolder ? { appFolder: this.appFolder } : {}) };
  }

  async readSnapshot(): Promise<SnapshotBody> {
    if (this.readDelayMs) await new Promise((r) => setTimeout(r, this.readDelayMs));
    return { project: { name: this.projectName }, sequence: this.sequence ? structuredClone(this.sequence) : null };
  }

  async readProject(): Promise<ProjectListing> {
    const media = [...new Map(this.clips().filter((c) => c.mediaPath).map((c) => [c.mediaPath!, c])).values()];
    const sequences = [...(this.sequence ? [this.sequence] : []), ...this.others].map((s) => ({ id: s.id, name: s.name, open: s === this.sequence }));
    return structuredClone({ items: [...this.items, ...media.map((c) => ({ id: `item-${c.name}`, name: c.name, kind: "media" as const, binId: "root", file: c.mediaPath! }))], more: false, sequences });
  }

  async writeFrame(_seconds: number, file: string): Promise<void> {
    fs.writeFileSync(file, DOT);
  }

  async setPlaying(playing: boolean): Promise<void> {
    this.playing = playing;
  }

  async getPlayhead(): Promise<number> {
    return this.playhead;
  }

  async setPlayhead(seconds: number): Promise<void> {
    if (!this.sequence) throw new Error("No sequence is open.");
    this.playhead = Math.max(0, Math.min(seconds, this.sequence.duration));
  }

  async setSelection(clipIds: string[]): Promise<void> {
    if (!this.sequence) throw new Error("No sequence is open.");
    const wanted = new Set(clipIds);
    const known = new Set(this.clips().map((c) => c.id));
    for (const id of wanted) if (!known.has(id)) throw new Error(`Unknown clip: ${id}`);
    for (const c of this.clips()) c.selected = wanted.has(c.id);
    this.changed(); // real Premiere fires SELECTION_CHANGED
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ---------- changes requested through an approved plan ----------

  async apply(op: Operation): Promise<{ clipId?: string }> {
    if (!this.sequence) throw new Error("No sequence is open.");
    if (this.faults.fail?.includes(op.type)) throw new Error("Simulated failure: Premiere refused the operation.");
    this.appliedCount += 1;
    if (this.faults.ignore?.includes(op.type)) return {};
    const sequence = this.sequence;
    const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
    switch (op.type) {
      case "clip.move": {
        const clip = this.find(op.clipId);
        const lists = [sequence.videoTracks, sequence.audioTracks];
        const tracks = lists.find((list) => list.some((t) => t.clips.includes(clip)))!;
        const from = tracks.find((t) => t.clips.includes(clip))!;
        const to = op.trackIndex === undefined ? from : tracks.find((t) => t.index === op.trackIndex);
        if (!to) throw new Error("No such track.");
        const end = op.start + (clip.end - clip.start);
        if (to.clips.some((c) => c !== clip && c.start < end - 1e-6 && op.start < c.end - 1e-6)) throw new Error("The destination is occupied.");
        from.clips = from.clips.filter((c) => c !== clip);
        shiftKeyframes(clip, op.start - clip.start);
        clip.start = op.start;
        clip.end = end;
        to.clips.push(clip);
        to.clips.sort((a, b) => a.start - b.start);
        break;
      }
      case "clip.trim": {
        const clip = this.find(op.clipId);
        const head = (op.start - clip.start) * clip.speed;
        const length = (op.end - op.start) * clip.speed;
        if (clip.reversed) {
          clip.sourceOut -= head;
          clip.sourceIn = clip.sourceOut - length;
        } else {
          clip.sourceIn += head;
          clip.sourceOut = clip.sourceIn + length;
        }
        clip.start = op.start;
        clip.end = op.end;
        break;
      }
      case "clip.remove":
        this.find(op.clipId);
        for (const track of [...sequence.videoTracks, ...sequence.audioTracks]) track.clips = track.clips.filter((c) => c.id !== op.clipId);
        break;
      case "clip.setDisabled":
        this.find(op.clipId).disabled = op.disabled;
        break;
      case "clip.split": {
        // The way the real executor has to do it: a copy on the same track, then both trimmed.
        const first = this.find(op.clipId);
        const track = [...sequence.videoTracks, ...sequence.audioTracks].find((t) => t.clips.includes(first))!;
        if (op.at <= first.start || op.at >= first.end) throw new Error("The cut is outside the clip.");
        const second: Clip = { ...structuredClone(first), id: `clip-${nextId++}`, selected: false };
        const source = (op.at - first.start) * first.speed;
        if (first.reversed) {
          first.sourceIn = first.sourceOut - source;
          second.sourceOut = first.sourceIn;
        } else {
          first.sourceOut = first.sourceIn + source;
          second.sourceIn = first.sourceOut;
        }
        first.end = op.at;
        second.start = op.at;
        second.transitionIn = undefined;
        first.transitionOut = undefined;
        track.clips.push(second);
        track.clips.sort((a, b) => a.start - b.start);
        break;
      }
      case "clip.rename":
        this.find(op.clipId).name = op.name;
        break;
      case "graphic.place": {
        // What the real executor has to do: import the file into the project, then overwrite it onto the track.
        const track = sequence.videoTracks.find((t) => t.index === op.trackIndex);
        if (!track) throw new Error("No such track.");
        if (!op.file || !op.duration) throw new Error("There is no file to import.");
        const end = op.start + op.duration;
        if (track.clips.some((c) => c.start < end - 1e-6 && op.start < c.end - 1e-6)) throw new Error("The destination is occupied.");
        const clip: Clip = { id: `clip-${nextId++}`, name: op.name ?? "Graphic", start: op.start, end, sourceIn: 0, sourceOut: op.duration, speed: 1, reversed: false, disabled: false, selected: false, kind: "graphic", mediaPath: op.file, effects: intrinsicEffects("video") };
        track.clips.push(clip);
        track.clips.sort((a, b) => a.start - b.start);
        this.recomputeDuration();
        this.changed();
        return { clipId: clip.id };
      }
      case "text.place": {
        const track = sequence.videoTracks.find((t) => t.index === op.trackIndex);
        if (!track) throw new Error("No such track.");
        if (!op.file) throw new Error("There is no text to place.");
        if (op.replaceClipId !== undefined) {
          const old = this.find(op.replaceClipId);
          for (const each of sequence.videoTracks) each.clips = each.clips.filter((c) => c !== old);
        }
        const end = op.start + op.duration;
        if (track.clips.some((c) => c.start < end - 1e-6 && op.start < c.end - 1e-6)) throw new Error("The destination is occupied.");
        const clip: Clip = { id: `clip-${nextId++}`, name: op.name ?? "Text", start: op.start, end, sourceIn: 0, sourceOut: op.duration, speed: 1, reversed: false, disabled: false, selected: false, kind: "graphic", effects: intrinsicEffects("video") };
        track.clips.push(clip);
        track.clips.sort((a, b) => a.start - b.start);
        this.recomputeDuration();
        this.changed();
        return { clipId: clip.id };
      }
      case "asset.place": {
        const audio = op.mediaKind === "audio";
        const track = (audio ? sequence.audioTracks : sequence.videoTracks).find((t) => t.index === op.trackIndex);
        if (!track) throw new Error("No such track.");
        if (!op.file || !op.duration) throw new Error("There is no file to import.");
        const end = op.start + op.duration;
        if (track.clips.some((c) => c.start < end - 1e-6 && op.start < c.end - 1e-6)) throw new Error("The destination is occupied.");
        const clip: Clip = { id: `clip-${nextId++}`, name: op.name ?? "Asset", start: op.start, end, sourceIn: 0, sourceOut: op.duration, speed: 1, reversed: false, disabled: false, selected: false, kind: audio ? "audio" : "video", mediaPath: op.file, effects: intrinsicEffects(audio ? "audio" : "video") };
        track.clips.push(clip);
        track.clips.sort((a, b) => a.start - b.start);
        this.recomputeDuration();
        this.changed();
        return { clipId: clip.id };
      }
      case "graphic.remove": {
        const clip = this.find(op.clipId);
        for (const track of sequence.videoTracks) track.clips = track.clips.filter((c) => c !== clip);
        break;
      }
      case "track.setMuted": {
        const track = (op.trackKind === "video" ? sequence.videoTracks : sequence.audioTracks).find((t) => t.index === op.trackIndex);
        if (!track) throw new Error("No such track.");
        track.muted = op.muted;
        break;
      }
      case "effect.add": {
        const effect = createEffect(op.matchName);
        if (!effect) throw new Error(`Premiere has no effect called ${op.matchName}.`);
        (this.find(op.clipId).effects ??= []).push(effect);
        break;
      }
      case "effect.remove": {
        const effects = this.find(op.clipId).effects ?? [];
        const effect = effects[op.effectIndex];
        if (!effect || effect.intrinsic) throw new Error("That effect cannot be removed.");
        effects.splice(op.effectIndex, 1);
        break;
      }
      case "effect.setParam": {
        const param = this.param(op.clipId, op.effectIndex, op.paramIndex);
        if (param.keyframes.length > 0) throw new Error("The parameter is time-varying.");
        param.value = op.value;
        break;
      }
      case "effect.setKeyframes": {
        const param = this.param(op.clipId, op.effectIndex, op.paramIndex);
        param.keyframes = expandKeyframes([...op.keyframes].sort((a, b) => a.time - b.time), sequence.frameRate);
        break;
      }
      case "transition.add": {
        const name = transitionName(op.matchName);
        if (!name) throw new Error(`Premiere has no transition called ${op.matchName}.`);
        const clip = this.find(op.clipId);
        const transition = { matchName: op.matchName, name, duration: op.duration };
        if (op.edge === "start") clip.transitionIn = transition;
        else clip.transitionOut = transition;
        break;
      }
      case "transition.remove": {
        const clip = this.find(op.clipId);
        if (op.edge === "start") clip.transitionIn = undefined;
        else clip.transitionOut = undefined;
        break;
      }
      case "marker.add":
        sequence.markers.push({ name: op.name, start: op.start, duration: op.duration, type: op.markerType });
        break;
      case "marker.remove":
        sequence.markers = sequence.markers.filter((m) => !(m.name === op.name && near(m.start, op.start)));
        break;
      case "bin.create":
        this.items.push({ id: `bin-${this.items.length}`, name: op.name, kind: "bin", binId: op.parentId ?? "root" });
        break;
      case "item.move":
      case "item.rename":
        for (const id of op.type === "item.move" ? op.itemIds : [op.itemId]) {
          const item = this.items.find((one) => one.id === id);
          if (!item) throw new Error("There is no such item in the project.");
          if (op.type === "item.move") item.binId = op.binId;
          else item.name = op.name;
        }
        break;
      case "media.import":
        for (const file of op.files ?? []) this.items.push({ id: `item-${this.items.length}`, name: file.split(/[\\/]/).at(-1)!, kind: "media", binId: op.binId ?? "root", file });
        break;
      case "sequence.create": {
        const made: SequenceSnapshot = { ...structuredClone(sequence), id: `seq-${this.others.length + 2}`, name: op.name, width: op.width ?? sequence.width, height: op.height ?? sequence.height, markers: [] };
        for (const track of [...made.videoTracks, ...made.audioTracks]) track.clips = [];
        this.others.push(sequence);
        this.sequence = made;
        break;
      }
      case "sequence.duplicate":
        this.others.push({ ...structuredClone(sequence), id: `seq-${this.others.length + 2}`, name: op.name });
        break;
      case "sequence.open": {
        const wanted = this.others.find((one) => one.id === op.sequenceId);
        if (!wanted) throw new Error("There is no such sequence in the project.");
        this.others = [...this.others.filter((one) => one !== wanted), sequence];
        this.sequence = wanted;
        break;
      }
      case "sequence.export":
        fs.writeFileSync(op.file!, "a simulated export: there is no picture in this file");
        break;
      case "captions.place":
      case "template.place":
      case "clips.link":
      case "sequence.setInOut":
        break; // the snapshot does not show these
      default:
        this.sequence = simulate(sequence, op);
    }
    this.recomputeDuration();
    this.changed();
    return {};
  }

  async createCheckpoint(label: string): Promise<Checkpoint> {
    if (!this.sequence) throw new Error("No sequence is open.");
    const id = `cp-${this.checkpoints.size + 1}-${Date.now().toString(36)}`;
    const name = `${this.sequence.name} · checkpoint · ${label}`.slice(0, 200);
    this.checkpoints.set(id, { name, sequence: structuredClone(this.sequence) });
    return { id, name };
  }

  async restoreCheckpoint(checkpointId: string): Promise<void> {
    const checkpoint = this.checkpoints.get(checkpointId);
    if (!checkpoint) throw new Error("That checkpoint no longer exists.");
    this.sequence = structuredClone(checkpoint.sequence);
    this.changed();
  }

  // ---------- "the user did something in Premiere" ----------

  clips(): Clip[] {
    return this.sequence ? [...this.sequence.videoTracks, ...this.sequence.audioTracks].flatMap((t) => t.clips) : [];
  }

  moveClip(clipId: string, newStart: number): void {
    const c = this.find(clipId);
    const length = c.end - c.start;
    c.start = Math.max(0, newStart);
    c.end = c.start + length;
    this.recomputeDuration();
    this.changed();
  }

  trimClipEnd(clipId: string, newEnd: number): void {
    const c = this.find(clipId);
    if (newEnd <= c.start) throw new Error("End must be after start.");
    c.sourceOut = c.sourceIn + (newEnd - c.start) * c.speed;
    c.end = newEnd;
    this.recomputeDuration();
    this.changed();
  }

  removeClip(clipId: string): void {
    if (!this.sequence) return;
    for (const track of [...this.sequence.videoTracks, ...this.sequence.audioTracks]) {
      track.clips = track.clips.filter((c) => c.id !== clipId);
    }
    this.recomputeDuration();
    this.changed();
  }

  closeSequence(): void {
    this.sequence = null;
    this.playhead = 0;
    this.changed();
  }

  play(): void {
    if (this.playTimer || !this.sequence) return;
    const step = 1 / this.sequence.frameRate;
    this.playTimer = setInterval(() => {
      if (!this.sequence || this.playhead >= this.sequence.duration) return this.pause();
      this.playhead = Math.min(this.sequence.duration, this.playhead + step);
    }, step * 1000);
  }

  pause(): void {
    if (this.playTimer) clearInterval(this.playTimer);
    this.playTimer = null;
  }

  private find(clipId: string): Clip {
    const c = this.clips().find((x) => x.id === clipId);
    if (!c) throw new Error(`Unknown clip: ${clipId}`);
    return c;
  }

  private param(clipId: string, effectIndex: number, paramIndex: number): EffectParam {
    const param = this.find(clipId).effects?.[effectIndex]?.params.find((p) => p.index === paramIndex);
    if (!param) throw new Error("No such effect parameter.");
    return param;
  }

  private recomputeDuration(): void {
    if (this.sequence) this.sequence.duration = Math.max(0, ...this.clips().map((c) => c.end));
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}

/**
 * Reads VIBE_SIM_MEDIA: `clip name=path` pairs separated by `;`, giving simulated clips real
 * files to stand on. Example: `Gameplay intro.mp4=C:\\footage\\intro.mp4;Music bed.wav=C:\\music\\bed.wav`
 */
export function mediaFromEnv(value: string | undefined): Record<string, string> {
  const media: Record<string, string> = {};
  for (const pair of (value ?? "").split(";")) {
    const at = pair.indexOf("=");
    if (at > 0 && pair.slice(at + 1).trim()) media[pair.slice(0, at).trim()] = pair.slice(at + 1).trim();
  }
  return media;
}
