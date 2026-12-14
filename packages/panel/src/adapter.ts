// Real-Premiere implementation of PremiereAdapter: reading the open sequence, navigation, and
// carrying out the typed operations of an approved plan.
//
// STATUS: UNVERIFIED IN PREMIERE. This file type-checks against Adobe's published definitions
// for Premiere Pro 26.5.1 and passes tests against a stand-in for that interface
// (test/fake-premiere.ts), which encodes our reading of Adobe's documentation. It has never
// run inside Premiere. Every assumption that needs a live run is marked "UNVERIFIED" and is
// listed in docs/REAL_PREMIERE_CHECKLIST.md. Do not describe this as working in Premiere until
// that checklist records a pass on a licensed installation.
//
// Only documented UXP APIs are used. Patterns for transactions, cloning, effects and markers
// follow Adobe's own sample panel (AdobeDocs/uxp-premiere-pro-samples, Apache-2.0).
//
// Every change goes through `transact`: created inside lockedAccess (mandatory since 26.3) and
// executed as one transaction with a readable undo label, so it shows in Premiere's Edit menu.
import type { PremiereAdapter, SnapshotBody } from "@vibe/executor-core";
import { expandKeyframes } from "@vibe/protocol";
import type { Capabilities, Checkpoint, Clip, Effect, EffectParam, HostInfo, Keyframe, Marker, Operation, SequenceSnapshot, Track, Transition } from "@vibe/protocol";
import type { Action, AudioClipTrackItem, AudioTrack, ComponentParam, FolderItem, Project, ProjectItem, Sequence, TickTime, VideoClipTrackItem, VideoTrack, premierepro } from "@adobe/premierepro";
import { INTRINSIC } from "./intrinsic.ts";

type TrackItem = VideoClipTrackItem | AudioClipTrackItem;
type Kind = "video" | "audio";
type Catalog = NonNullable<Capabilities["catalog"]>;

const TICKS_PER_SECOND = 254016000000;
/** Premiere has no "clip edited" event, so the sequence is re-read on this interval to catch edits. */
const CHANGE_POLL_MS = 1500;
/** Above this many clips, effects are read only for selected clips: walking every effect of a long timeline is too slow. */
const EFFECT_READ_LIMIT = 400;
/** The bin imported graphics and assets are kept in. */
const BIN_NAME = "Vibe Editor";

export interface HostVersions {
  /** e.g. "26.5.1", from require("uxp").host.version */
  premiere: string;
  uxp?: string;
}

/** What the adapter remembers about each clip of the most recent read. */
interface Known {
  item: TrackItem;
  kind: Kind;
  trackIndex: number;
  clip: Clip;
}

function parseVersion(version: string): [number, number] {
  const [major, minor] = version.split(".").map((part) => Number.parseInt(part, 10));
  return [major || 0, minor || 0];
}

/**
 * Feature map for the running Premiere. Features are enabled only when the documented API
 * for them exists in this version; anything unknown stays off.
 */
export function probeFeatures(ppro: premierepro, version: string): Record<string, boolean> {
  const [major, minor] = parseVersion(version);
  const atLeast = (wantMajor: number, wantMinor: number) => major > wantMajor || (major === wantMajor && minor >= wantMinor);
  const has = (name: string) => (ppro as unknown as Record<string, unknown>)[name] !== undefined;
  const transactions = atLeast(26, 3); // executeTransaction + lockedAccess are mandatory from 26.3
  const editor = transactions && has("SequenceEditor");
  return {
    "project.read": has("Project"),
    "project.import": transactions,
    "sequence.read": has("Project"),
    "sequence.clone": transactions,
    "clip.insert": editor,
    "clip.overwrite": editor,
    "clip.remove": editor,
    "clip.move": transactions,
    "clip.trim": transactions,
    "clip.disable": transactions,
    "plan.execute": editor,
    "clip.razor": false, // no razor in the 26.x interface; clip.split below is the substitute
    "clip.split": editor,
    "clip.rename": transactions,
    "graphic.place": editor,
    "asset.place": editor,
    "clip.speed": false, // read-only in the interface
    "track.manage": false,
    "track.mute": true,
    "effects.read": true,
    "effects.params": transactions,
    "effects.video": transactions && has("VideoFilterFactory"),
    "effects.remove": transactions && has("VideoFilterFactory"),
    "effects.audio": false, // audio effects can only be created by display name, which differs by language
    "effects.keyframes": transactions,
    "transitions.video": transactions && has("TransitionFactory"),
    "transitions.audio": false,
    "graphics.createText": false,
    "mogrt.insert": editor,
    "mogrt.text": false,
    "captions.write": false,
    markers: transactions && has("Markers"),
    "export.frame": has("Exporter"),
    "export.sequence": has("EncoderManager"),
    transcript: has("Transcript"),
    "playback.control": false,
  };
}

const samePath = (a: string, b: string) => a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase();
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Turns a value read from Premiere into the plain form the protocol uses. */
function plainValue(raw: unknown): { type: EffectParam["type"]; value: EffectParam["value"] } {
  if (typeof raw === "number" && Number.isFinite(raw)) return { type: "number", value: raw };
  if (typeof raw === "boolean") return { type: "boolean", value: raw };
  if (raw && typeof raw === "object") {
    const point = raw as { x?: unknown; y?: unknown };
    if (typeof point.x === "number" && typeof point.y === "number" && Number.isFinite(point.x) && Number.isFinite(point.y)) return { type: "point", value: [point.x, point.y] };
  }
  // Colours, menus and text are shown as present but cannot be set.
  // UNVERIFIED: the range of Premiere's colour channels (0 to 1 or 0 to 255), which is why colours are not settable yet.
  return { type: "other", value: null };
}

export class UxpPremiereAdapter implements PremiereAdapter {
  private readonly ppro: premierepro;
  private readonly versions: HostVersions;
  /** clip id → what is known about it, from the most recent full read */
  private known = new Map<string, Known>();
  private frameRate = 30;
  private catalog: Catalog | undefined;
  /** true while a change is being made, so the change poll does not read half-finished states */
  private writing = false;
  /** file path → the project item it was imported as */
  private imported = new Map<string, ProjectItem>();

  constructor(ppro: premierepro, versions: HostVersions) {
    this.ppro = ppro;
    this.versions = versions;
  }

  /** Reads the installed effects and transitions once. Call before the first capabilities(). */
  async prepare(): Promise<void> {
    const catalog: Catalog = { effects: [], transitions: [] };
    try {
      const matchNames = await this.ppro.VideoFilterFactory.getMatchNames();
      // UNVERIFIED: that display names come back in the same order as match names.
      const displayNames = await this.ppro.VideoFilterFactory.getDisplayNames().catch(() => [] as string[]);
      const aligned = displayNames.length === matchNames.length;
      matchNames.slice(0, 5000).forEach((matchName, i) => {
        if (matchName) catalog.effects.push({ matchName: matchName.slice(0, 256), name: (aligned ? displayNames[i] ?? matchName : matchName).slice(0, 256) });
      });
    } catch {
      /* no effect list: effects can still be read from clips */
    }
    try {
      for (const matchName of (await this.ppro.TransitionFactory.getVideoTransitionMatchNames()).slice(0, 2000)) {
        if (matchName) catalog.transitions.push({ matchName: matchName.slice(0, 256), name: matchName.slice(0, 256) });
      }
    } catch {
      /* no transition list */
    }
    this.catalog = catalog;
  }

  host(): HostInfo {
    return { app: "premierepro", version: this.versions.premiere, uxpVersion: this.versions.uxp };
  }

  capabilities(): Capabilities {
    return { simulated: false, features: probeFeatures(this.ppro, this.versions.premiere), ...(this.catalog ? { catalog: this.catalog } : {}) };
  }

  // ---------------------------------------------------------------- reading

  private async active(): Promise<{ project: Project | null; sequence: Sequence | null }> {
    // UNVERIFIED: whether these resolve to null/undefined or reject when nothing is open. A
    // rejection is passed on with Premiere's own words rather than taken for "nothing is open".
    const project = await this.ppro.Project.getActiveProject().catch((error: unknown) => {
      throw new Error(`asking for the open project failed: ${error instanceof Error ? error.message : String(error)}`);
    });
    if (!project) return { project: null, sequence: null };
    const sequence = await project.getActiveSequence().catch((error: unknown) => {
      throw new Error(`asking for the open sequence failed: ${error instanceof Error ? error.message : String(error)}`);
    });
    return { project, sequence: sequence ?? null };
  }

  private async mustBeOpen(): Promise<{ project: Project; sequence: Sequence }> {
    const { project, sequence } = await this.active();
    if (!project || !sequence) throw new Error("No sequence is open.");
    return { project, sequence };
  }

  async readSnapshot(): Promise<SnapshotBody> {
    const { project, sequence } = await this.active();
    if (!project || !sequence) {
      this.known = new Map();
      return { project: { name: project?.name ?? "" }, sequence: null };
    }
    const known = new Map<string, Known>();
    const snapshot = await this.readSequence(sequence, known, true);
    this.known = known;
    return { project: { name: project.name }, sequence: snapshot };
  }

  private tick(seconds: number): TickTime {
    return this.ppro.TickTime.createWithSeconds(seconds);
  }

  private clipId(kind: Kind, trackIndex: number, start: TickTime, end: TickTime): string {
    // The API exposes no persistent clip id, so one is built from position. It is valid only
    // until the next read, which is exactly what the protocol promises.
    return `${kind === "video" ? "V" : "A"}${trackIndex}:${start.ticks}:${end.ticks}`;
  }

  private async readSequence(sequence: Sequence, known: Map<string, Known>, withEffects: boolean): Promise<SequenceSnapshot> {
    const frame = await sequence.getFrameSize();
    // UNVERIFIED: getTimebase() is documented as the sequence time base; assumed to be ticks per frame.
    const ticksPerFrame = Number(await sequence.getTimebase());
    const frameRate = ticksPerFrame > 0 ? TICKS_PER_SECOND / ticksPerFrame : 30;
    this.frameRate = frameRate;

    const videoTracks: Track[] = [];
    const videoCount = await sequence.getVideoTrackCount();
    for (let i = 0; i < videoCount; i++) videoTracks.push(await this.readTrack(await sequence.getVideoTrack(i), i, "video", known));

    const audioTracks: Track[] = [];
    const audioCount = await sequence.getAudioTrackCount();
    for (let i = 0; i < audioCount; i++) audioTracks.push(await this.readTrack(await sequence.getAudioTrack(i), i, "audio", known));

    if (withEffects) {
      const all = [...known.values()];
      const wanted = all.length <= EFFECT_READ_LIMIT ? all : all.filter((entry) => entry.clip.selected);
      for (const entry of wanted) {
        try {
          entry.clip.effects = await this.readEffects(entry);
        } catch {
          /* effects stay unknown for this clip; the rest of the timeline is still shown */
        }
      }
    }

    const markers: Marker[] = [];
    try {
      const owner = await this.ppro.Markers.getMarkers(sequence);
      for (const marker of owner.getMarkers().slice(0, 10_000)) {
        markers.push({ name: marker.getName().slice(0, 512), start: Math.max(0, marker.getStart().seconds), duration: Math.max(0, marker.getDuration().seconds), type: marker.getType().slice(0, 64) });
      }
    } catch {
      /* markers are optional; a failure here must not hide the timeline */
    }

    const end = (await sequence.getEndTime()).seconds;
    return {
      id: sequence.guid.toString(),
      name: sequence.name.slice(0, 512),
      frameRate,
      width: Math.max(1, Math.round(frame.width)),
      height: Math.max(1, Math.round(frame.height)),
      duration: Math.max(0, end),
      videoTracks,
      audioTracks,
      markers,
    };
  }

  private trackItems(track: VideoTrack | AudioTrack, type: number): TrackItem[] {
    // The published type for AudioTrack.getTrackItems is `[]`, hence the cast.
    return ((track.getTrackItems(type, false) as unknown) as TrackItem[] | undefined) ?? [];
  }

  private async readTrack(track: VideoTrack | AudioTrack, index: number, kind: Kind, known: Map<string, Known>): Promise<Track> {
    const clips: Clip[] = [];
    for (const item of this.trackItems(track, this.ppro.Constants.TrackItemType.CLIP)) {
      const [name, start, end, inPoint, outPoint, speed, reversed, disabled, selected] = await Promise.all([
        item.getName(),
        item.getStartTime(),
        item.getEndTime(),
        item.getInPoint(),
        item.getOutPoint(),
        item.getSpeed(),
        item.isSpeedReversed(),
        item.isDisabled(),
        item.getIsSelected(),
      ]);
      let adjustment = false;
      if (kind === "video") {
        try {
          adjustment = await (item as VideoClipTrackItem).isAdjustmentLayer();
        } catch {
          adjustment = false;
        }
      }
      // UNVERIFIED: that a track item's project item casts to a clip and reports a usable local path.
      let mediaPath: string | undefined;
      try {
        const source = this.ppro.ClipProjectItem.cast(await item.getProjectItem());
        const file = source ? await source.getMediaFilePath() : "";
        if (file && file.length <= 2048) mediaPath = file;
      } catch {
        mediaPath = undefined; // generated items (titles, adjustment layers) have no file
      }
      const id = this.clipId(kind, index, start, end);
      if (known.has(id)) continue;
      const clip: Clip = {
        id,
        name: name.slice(0, 512),
        start: Math.max(0, start.seconds),
        end: Math.max(0, end.seconds),
        sourceIn: Math.max(0, inPoint.seconds),
        sourceOut: Math.max(0, outPoint.seconds),
        speed: speed > 0 ? speed : 1,
        reversed: Boolean(reversed),
        disabled,
        selected,
        // UNVERIFIED: no documented way to tell graphics (MOGRT, text) from ordinary video clips.
        kind: kind === "audio" ? "audio" : adjustment ? "adjustment" : "video",
        ...(mediaPath ? { mediaPath } : {}),
      };
      known.set(id, { item, kind, trackIndex: index, clip });
      clips.push(clip);
    }
    if (kind === "video" && clips.length > 0) await this.readTransitions(track as VideoTrack, clips);
    let muted = false;
    try {
      muted = await track.isMuted();
    } catch {
      muted = false;
    }
    return { index, name: (track.name || `${kind === "video" ? "V" : "A"}${index + 1}`).slice(0, 512), muted, clips };
  }

  /**
   * Attaches each transition on the track to the clip edge it sits on.
   * UNVERIFIED: that transitions are listed as track items with their own start, end, name and match name.
   */
  private async readTransitions(track: VideoTrack, clips: Clip[]): Promise<void> {
    let items: TrackItem[] = [];
    try {
      items = this.trackItems(track, this.ppro.Constants.TrackItemType.TRANSITION);
    } catch {
      return;
    }
    const tolerance = 0.5 / this.frameRate + 1e-4;
    for (const item of items) {
      try {
        const [start, end, name, matchName] = await Promise.all([item.getStartTime(), item.getEndTime(), item.getName(), item.getMatchName()]);
        const transition: Transition = { matchName: (matchName || name || "transition").slice(0, 256), name: (name || matchName || "").slice(0, 512), duration: Math.max(0, end.seconds - start.seconds) };
        for (const clip of clips) {
          const atStart = Math.abs(start.seconds - clip.start) <= tolerance || (start.seconds < clip.start - tolerance && end.seconds > clip.start + tolerance);
          const atEnd = Math.abs(end.seconds - clip.end) <= tolerance || (start.seconds < clip.end - tolerance && end.seconds > clip.end + tolerance);
          if (atStart) clip.transitionIn = transition;
          if (atEnd) clip.transitionOut = transition;
        }
      } catch {
        /* skip a transition that cannot be read */
      }
    }
  }

  /**
   * Keyframe positions are converted between the timeline and the clip's source time.
   * UNVERIFIED: that Premiere measures keyframe positions in source time. If it uses timeline
   * time or time from the clip's start instead, only these two functions change.
   */
  private toKeyTime(clip: Clip, timelineSeconds: number): number {
    return clip.sourceIn + (timelineSeconds - clip.start) * clip.speed;
  }

  private fromKeyTime(clip: Clip, keySeconds: number): number {
    return Math.max(0, clip.start + (keySeconds - clip.sourceIn) / clip.speed);
  }

  private interpolationName(mode: number): Keyframe["interpolation"] {
    const modes = this.ppro.Keyframe;
    if (mode === modes.INTERPOLATION_MODE_HOLD) return "hold";
    if (mode === modes.INTERPOLATION_MODE_BEZIER) return "bezier";
    return "linear";
  }

  private async readEffects(entry: Known): Promise<Effect[]> {
    const chain = await entry.item.getComponentChain();
    const effects: Effect[] = [];
    const count = Math.min(chain.getComponentCount(), 100);
    for (let c = 0; c < count; c++) {
      const component = chain.getComponentAtIndex(c);
      const [matchName, displayName] = await Promise.all([component.getMatchName(), component.getDisplayName()]);
      const params: EffectParam[] = [];
      const paramCount = Math.min(component.getParamCount(), 300);
      for (let p = 0; p < paramCount; p++) {
        try {
          params.push(await this.readParam(entry.clip, component.getParam(p), p));
        } catch {
          /* a parameter that cannot be read is left out; its index stays reserved */
        }
      }
      effects.push({ matchName: (matchName || `component-${c}`).slice(0, 256), name: (displayName || matchName || "").slice(0, 512), intrinsic: INTRINSIC.has(matchName), params });
    }
    return effects;
  }

  private async readParam(clip: Clip, param: ComponentParam, index: number): Promise<EffectParam> {
    const start = await param.getStartValue();
    const { type, value } = plainValue(start?.value?.value);
    const keyframes: Keyframe[] = [];
    if (type !== "other" && param.isTimeVarying()) {
      for (const time of param.getKeyframeListAsTickTimes().slice(0, 5000)) {
        const key = param.getKeyframePtr(time);
        const read = plainValue(key?.value?.value);
        if (read.type !== "number" && read.type !== "point") continue;
        let mode = this.ppro.Keyframe.INTERPOLATION_MODE_LINEAR;
        try {
          mode = await key.getTemporalInterpolationMode();
        } catch {
          /* treated as linear */
        }
        keyframes.push({ time: this.fromKeyTime(clip, time.seconds), value: read.value as number | [number, number], interpolation: this.interpolationName(mode) });
      }
      keyframes.sort((a, b) => a.time - b.time);
    }
    return { index, name: (param.displayName || `Parameter ${index + 1}`).slice(0, 512), type, value, keyframes };
  }

  async getPlayhead(): Promise<number> {
    const { sequence } = await this.active();
    if (!sequence) return 0;
    return Math.max(0, (await sequence.getPlayerPosition()).seconds);
  }

  async setPlayhead(seconds: number): Promise<void> {
    const { sequence } = await this.mustBeOpen();
    const ok = await sequence.setPlayerPosition(this.tick(seconds));
    if (!ok) throw new Error("Premiere refused to move the playhead.");
  }

  async setSelection(clipIds: string[]): Promise<void> {
    const { sequence } = await this.mustBeOpen();
    const wanted = clipIds.map((id) => this.mustKnow(id).item);
    // UNVERIFIED: that a selection built in this callback can be applied inside it.
    let applied = false;
    this.ppro.TrackItemSelection.createEmptySelection((selection) => {
      for (const item of wanted) selection.addItem(item, true);
      applied = sequence.setSelection(selection);
    });
    if (!applied) throw new Error("Premiere refused the selection.");
  }

  // ---------------------------------------------------------------- changing the project

  /**
   * Runs the actions `build` creates as one undoable step. `build` runs synchronously inside
   * lockedAccess, as Premiere requires from 26.3, so everything it needs must already be read.
   */
  private transact(project: Project, label: string, build: () => Action[]): void {
    let ok = false;
    project.lockedAccess(() => {
      ok = project.executeTransaction((compound) => {
        for (const action of build()) compound.addAction(action);
      }, `Vibe: ${label}`);
    });
    if (!ok) throw new Error(`Premiere refused the change (${label}).`);
  }

  private mustKnow(clipId: string): Known {
    const entry = this.known.get(clipId);
    if (!entry) throw new Error("That clip is no longer on the timeline.");
    return entry;
  }

  private async currentId(entry: Known, trackIndex = entry.trackIndex): Promise<string> {
    const [start, end] = await Promise.all([entry.item.getStartTime(), entry.item.getEndTime()]);
    return this.clipId(entry.kind, trackIndex, start, end);
  }

  private async track(sequence: Sequence, kind: Kind, index: number): Promise<VideoTrack | AudioTrack> {
    const count = kind === "video" ? await sequence.getVideoTrackCount() : await sequence.getAudioTrackCount();
    if (index >= count) throw new Error(`There is no ${kind} track ${index + 1}.`);
    return kind === "video" ? sequence.getVideoTrack(index) : sequence.getAudioTrack(index);
  }

  /** The clip that starts at `seconds` on a track, found by position because new clips have no other handle. */
  private async itemAt(sequence: Sequence, kind: Kind, trackIndex: number, seconds: number): Promise<TrackItem | null> {
    const tolerance = 0.5 / this.frameRate + 1e-4;
    for (const item of this.trackItems(await this.track(sequence, kind, trackIndex), this.ppro.Constants.TrackItemType.CLIP)) {
      if (Math.abs((await item.getStartTime()).seconds - seconds) <= tolerance) return item;
    }
    return null;
  }

  private mediaType(kind: Kind) {
    return kind === "video" ? this.ppro.Constants.MediaType.VIDEO : this.ppro.Constants.MediaType.AUDIO;
  }

  private remove(project: Project, sequence: Sequence, entry: Pick<Known, "item" | "kind">, label: string, extra: () => Action[] = () => []): void {
    const editor = this.ppro.SequenceEditor.getEditor(sequence);
    let failure: unknown = null;
    // UNVERIFIED: whether a selection is usable outside this callback; the whole step runs inside it to be safe.
    this.ppro.TrackItemSelection.createEmptySelection((selection) => {
      try {
        selection.addItem(entry.item, true);
        // No ripple: the gap stays, exactly as the plan predicted. Limited to this clip's kind so a linked partner is not taken with it.
        this.transact(project, label, () => [...extra(), editor.createRemoveItemsAction(selection, false, this.mediaType(entry.kind), false)]);
      } catch (error) {
        failure = error;
      }
    });
    if (failure) throw failure;
  }

  async apply(operation: Operation): Promise<{ clipId?: string }> {
    const { project, sequence } = await this.mustBeOpen();
    this.writing = true;
    try {
      return await this.applyTo(project, sequence, operation);
    } finally {
      this.writing = false;
    }
  }

  private async applyTo(project: Project, sequence: Sequence, op: Operation): Promise<{ clipId?: string }> {
    switch (op.type) {
      case "clip.move":
        return this.move(project, sequence, this.mustKnow(op.clipId), op.start, op.trackIndex);
      case "clip.trim": {
        const entry = this.mustKnow(op.clipId);
        const { item, clip } = entry;
        const moveStart = Math.abs(op.start - clip.start) > 1e-6;
        const moveEnd = Math.abs(op.end - clip.end) > 1e-6;
        // UNVERIFIED: that set-start and set-end behave like dragging the clip's edges (the frames stay where they are).
        // An edge that grows goes first, so the clip never passes through zero length.
        const start = () => item.createSetStartAction(this.tick(op.start));
        const end = () => item.createSetEndAction(this.tick(op.end));
        this.transact(project, "trim clip", () => [...(moveEnd && op.end > clip.end ? [end()] : []), ...(moveStart ? [start()] : []), ...(moveEnd && op.end <= clip.end ? [end()] : [])]);
        return { clipId: await this.currentId(entry) };
      }
      case "clip.remove":
      case "graphic.remove":
        this.remove(project, sequence, this.mustKnow(op.clipId), "remove clip");
        return {};
      case "clip.setDisabled": {
        const { item } = this.mustKnow(op.clipId);
        this.transact(project, op.disabled ? "disable clip" : "enable clip", () => [item.createSetDisabledAction(op.disabled)]);
        return {};
      }
      case "clip.rename": {
        const { item } = this.mustKnow(op.clipId);
        this.transact(project, "rename clip", () => [item.createSetNameAction(op.name)]);
        return {};
      }
      case "clip.split":
        return this.split(project, sequence, this.mustKnow(op.clipId), op.at);
      case "track.setMuted": {
        const track = await this.track(sequence, op.trackKind, op.trackIndex);
        // Not a transaction in the interface, so it may not appear in Premiere's undo list.
        if (!(await track.setMute(op.muted))) throw new Error("Premiere refused to change the track's mute state.");
        return {};
      }
      case "effect.add": {
        const entry = this.mustKnow(op.clipId);
        if (entry.kind === "audio") throw new Error("Adding audio effects is not supported yet.");
        const chain = await (entry.item as VideoClipTrackItem).getComponentChain();
        const component = await this.ppro.VideoFilterFactory.createComponent(op.matchName);
        if (!component) throw new Error(`Premiere has no effect called ${op.matchName}.`);
        this.transact(project, "add effect", () => [chain.createAppendComponentAction(component)]);
        return {};
      }
      case "effect.remove": {
        const entry = this.mustKnow(op.clipId);
        const chain = await entry.item.getComponentChain();
        if (op.effectIndex >= chain.getComponentCount()) throw new Error("That effect is no longer on the clip.");
        const component = chain.getComponentAtIndex(op.effectIndex);
        const matchName = await component.getMatchName();
        if (op.matchName !== undefined && op.matchName !== matchName) throw new Error("The clip's effects changed; that is no longer the effect at this position.");
        if (INTRINSIC.has(matchName)) throw new Error("That effect belongs to every clip and cannot be removed.");
        this.transact(project, "remove effect", () => [chain.createRemoveComponentAction(component)]);
        return {};
      }
      case "effect.setParam": {
        const param = await this.param(this.mustKnow(op.clipId), op.effectIndex, op.paramIndex);
        if (param.isTimeVarying()) throw new Error("That setting has keyframes; change its keyframes instead.");
        const value = this.hostValue(op.value);
        this.transact(project, "change effect setting", () => [param.createSetValueAction(param.createKeyframe(value), true)]);
        return {};
      }
      case "effect.setKeyframes": {
        const entry = this.mustKnow(op.clipId);
        const param = await this.param(entry, op.effectIndex, op.paramIndex);
        const keys = expandKeyframes([...op.keyframes].sort((a, b) => a.time - b.time), this.frameRate);
        const modes = this.ppro.Keyframe;
        const wasVarying = param.isTimeVarying();
        const existing = wasVarying ? param.getKeyframeListAsTickTimes() : [];
        this.transact(project, "set keyframes", () => {
          if (keys.length === 0) return wasVarying ? [param.createSetTimeVaryingAction(false)] : [];
          const actions: Action[] = [];
          if (!wasVarying) actions.push(param.createSetTimeVaryingAction(true));
          for (const time of existing) actions.push(param.createRemoveKeyframeAction(time, false));
          for (const key of keys) {
            const keyframe = param.createKeyframe(this.hostValue(key.value));
            keyframe.position = this.tick(this.toKeyTime(entry.clip, key.time));
            actions.push(param.createAddKeyframeAction(keyframe));
          }
          for (const key of keys) {
            const mode = key.interpolation === "hold" ? modes.INTERPOLATION_MODE_HOLD : key.interpolation === "bezier" ? modes.INTERPOLATION_MODE_BEZIER : modes.INTERPOLATION_MODE_LINEAR;
            actions.push(param.createSetInterpolationAtKeyframeAction(this.tick(this.toKeyTime(entry.clip, key.time)), mode, false));
          }
          return actions;
        });
        return {};
      }
      case "transition.add": {
        const entry = this.mustKnow(op.clipId);
        if (entry.kind === "audio") throw new Error("Audio transitions are not supported yet.");
        const item = entry.item as VideoClipTrackItem;
        this.transact(project, "add transition", () => {
          const transition = this.ppro.TransitionFactory.createVideoTransition(op.matchName);
          if (!transition) throw new Error(`Premiere has no transition called ${op.matchName}.`);
          // Between two clips it has to take in both: one-sided, a dissolve would come out of black.
          const { clip } = entry;
          const alone = ![...this.known.values()].some((other) => other.kind === entry.kind && other.trackIndex === entry.trackIndex && Math.abs(op.edge === "start" ? other.clip.end - clip.start : other.clip.start - clip.end) < 0.5 / this.frameRate);
          const options = new this.ppro.AddTransitionOptions().setApplyToStart(op.edge === "start").setDuration(this.tick(op.duration)).setForceSingleSided(alone);
          return [item.createAddVideoTransitionAction(transition, options)];
        });
        return {};
      }
      case "transition.remove": {
        const entry = this.mustKnow(op.clipId);
        if (entry.kind === "audio") throw new Error("Audio transitions are not supported yet.");
        const position = op.edge === "start" ? this.ppro.Constants.TransitionPosition.START : this.ppro.Constants.TransitionPosition.END;
        this.transact(project, "remove transition", () => [(entry.item as VideoClipTrackItem).createRemoveVideoTransitionAction(position)]);
        return {};
      }
      case "graphic.place":
        return this.place(project, sequence, "video", op.trackIndex, op.start, op.file, op.duration);
      case "asset.place":
        return this.place(project, sequence, op.mediaKind === "audio" ? "audio" : "video", op.trackIndex, op.start, op.file, op.duration);
      case "marker.add": {
        const markers = await this.ppro.Markers.getMarkers(sequence);
        this.transact(project, "add marker", () => [markers.createAddMarkerAction(op.name, op.markerType, this.tick(op.start), this.tick(op.duration), "")]);
        return {};
      }
      case "marker.remove": {
        const markers = await this.ppro.Markers.getMarkers(sequence);
        const marker = markers.getMarkers().find((m) => m.getName() === op.name && Math.abs(m.getStart().seconds - op.start) < 1e-3);
        if (!marker) throw new Error("That marker is no longer on the timeline.");
        this.transact(project, "remove marker", () => [markers.createRemoveMarkerAction(marker)]);
        return {};
      }
      default:
        // Never announced by this panel, so never asked for; the CEP panel has them.
        throw new Error("This panel cannot do that yet.");
    }
  }

  private hostValue(value: unknown) {
    if (typeof value === "number" || typeof value === "boolean") return value;
    if (Array.isArray(value) && value.length === 2) return new this.ppro.PointF(Number(value[0]), Number(value[1]));
    throw new Error("That kind of setting cannot be changed yet.");
  }

  private async param(entry: Known, effectIndex: number, paramIndex: number): Promise<ComponentParam> {
    const chain = await entry.item.getComponentChain();
    if (effectIndex >= chain.getComponentCount()) throw new Error("That effect is no longer on the clip.");
    const component = chain.getComponentAtIndex(effectIndex);
    if (paramIndex >= component.getParamCount()) throw new Error("That effect has no such setting.");
    return component.getParam(paramIndex);
  }

  private async move(project: Project, sequence: Sequence, entry: Known, start: number, trackIndex: number | undefined): Promise<{ clipId?: string }> {
    const { item, clip, kind } = entry;
    const target = trackIndex ?? entry.trackIndex;
    const delta = start - clip.start;
    if (target === entry.trackIndex) {
      // UNVERIFIED: that a negative amount moves the clip earlier.
      this.transact(project, "move clip", () => [item.createMoveAction(this.tick(delta))]);
      return { clipId: await this.currentId(entry) };
    }
    // The interface has no "change track": the clip is copied to the other track and the original taken away, as one step.
    // UNVERIFIED: that a copy made this way keeps the clip's effects, and what happens to a linked partner.
    await this.track(sequence, kind, target);
    const editor = this.ppro.SequenceEditor.getEditor(sequence);
    const up = target - entry.trackIndex;
    this.remove(project, sequence, entry, "move clip to another track", () => [editor.createCloneTrackItemAction(item, this.tick(delta), kind === "video" ? up : 0, kind === "audio" ? up : 0, kind === "video", false)]);
    const moved = await this.itemAt(sequence, kind, target, start);
    if (!moved) throw new Error("The clip did not arrive on the other track.");
    return { clipId: this.clipId(kind, target, await moved.getStartTime(), await moved.getEndTime()) };
  }

  /**
   * Cuts a clip in two. The interface has no razor, so a copy is made in the empty space after
   * the end of the sequence, both pieces are trimmed, and the copy is moved back into place.
   * This uses only the three things moving and trimming already rely on (copy, set an edge, move),
   * and nothing ever overlaps another clip on the way.
   * Two entries appear in Premiere's undo list: the copy, then the trim-and-move.
   * UNVERIFIED as a whole in Premiere, including what happens to a linked partner.
   */
  private async split(project: Project, sequence: Sequence, entry: Known, at: number): Promise<{ clipId?: string }> {
    const { item, clip, kind, trackIndex } = entry;
    const editor = this.ppro.SequenceEditor.getEditor(sequence);
    const sequenceEnd = (await sequence.getEndTime()).seconds;
    const away = Math.ceil(sequenceEnd - clip.start) + 10; // whole seconds, so the copy lands on a frame

    this.transact(project, "cut clip (copy)", () => [editor.createCloneTrackItemAction(item, this.tick(away), 0, 0, kind === "video", false)]);
    const copy = await this.itemAt(sequence, kind, trackIndex, clip.start + away);
    if (!copy) throw new Error("Premiere did not make the copy needed to cut the clip.");

    this.transact(project, "cut clip", () => [copy.createSetStartAction(this.tick(at + away)), item.createSetEndAction(this.tick(at)), copy.createMoveAction(this.tick(-away))]);
    return { clipId: await this.currentId(entry) };
  }

  /** Imports a file once (into the "Vibe Editor" bin when possible) and puts it on a track. */
  private async place(project: Project, sequence: Sequence, kind: Kind, trackIndex: number, start: number, file: string | undefined, duration: number | undefined): Promise<{ clipId?: string }> {
    if (!file || !duration) throw new Error("There is no file to import.");
    await this.track(sequence, kind, trackIndex);
    const source = await this.importOnce(project, file);
    const editor = this.ppro.SequenceEditor.getEditor(sequence);
    const end = start + duration;

    // An overwrite edit places picture and sound together. The half that was not asked for must
    // not land on top of something, so it is sent to a track that is empty over that stretch.
    // UNVERIFIED: that an index one past the last track creates a new track for an overwrite edit.
    const other: Kind = kind === "video" ? "audio" : "video";
    const otherIndex = await this.freeTrack(sequence, other, start, end);
    const videoIndex = kind === "video" ? trackIndex : otherIndex;
    const audioIndex = kind === "audio" ? trackIndex : otherIndex;
    this.transact(project, "place clip", () => [editor.createOverwriteItemAction(source, this.tick(start), videoIndex, audioIndex)]);

    const placed = await this.itemAt(sequence, kind, trackIndex, start);
    if (!placed) throw new Error("The new clip did not appear on the timeline.");
    // Pictures come in at Premiere's default still length, and sounds may be asked for shorter than the file.
    if (Math.abs((await placed.getEndTime()).seconds - end) > 0.5 / this.frameRate) this.transact(project, "set clip length", () => [placed.createSetEndAction(this.tick(end))]);
    return { clipId: this.clipId(kind, trackIndex, await placed.getStartTime(), await placed.getEndTime()) };
  }

  /** The lowest track of a kind with nothing between two times, or one past the last track. */
  private async freeTrack(sequence: Sequence, kind: Kind, start: number, end: number): Promise<number> {
    const count = kind === "video" ? await sequence.getVideoTrackCount() : await sequence.getAudioTrackCount();
    for (let index = 0; index < count; index++) {
      let busy = false;
      for (const item of this.trackItems(await this.track(sequence, kind, index), this.ppro.Constants.TrackItemType.CLIP)) {
        const [itemStart, itemEnd] = await Promise.all([item.getStartTime(), item.getEndTime()]);
        if (itemStart.seconds < end - 1e-6 && start < itemEnd.seconds - 1e-6) {
          busy = true;
          break;
        }
      }
      if (!busy) return index;
    }
    return count;
  }

  private async findImported(folder: FolderItem, file: string, depth: number): Promise<ProjectItem | null> {
    for (const child of await folder.getItems()) {
      if (child.type === this.ppro.ProjectItem.TYPE_BIN) {
        if (depth > 0) {
          const found = await this.findImported(this.ppro.FolderItem.cast(child), file, depth - 1);
          if (found) return found;
        }
        continue;
      }
      try {
        const clip = this.ppro.ClipProjectItem.cast(child);
        if (clip && samePath(await clip.getMediaFilePath(), file)) return child;
      } catch {
        /* not a media item */
      }
    }
    return null;
  }

  private async importOnce(project: Project, file: string): Promise<ProjectItem> {
    const cached = this.imported.get(file);
    if (cached) return cached;
    const root = await project.getRootItem();
    let source = await this.findImported(root, file, 4);
    if (!source) {
      let bin: ProjectItem | undefined;
      try {
        const isBin = (item: ProjectItem) => item.type === this.ppro.ProjectItem.TYPE_BIN && item.name === BIN_NAME;
        bin = (await root.getItems()).find(isBin);
        if (!bin) {
          this.transact(project, "create Vibe Editor bin", () => [root.createBinAction(BIN_NAME, false)]);
          bin = (await root.getItems()).find(isBin);
        }
      } catch {
        bin = undefined; // the file goes wherever Premiere puts imports
      }
      if (!(await project.importFiles([file], true, bin))) throw new Error("Premiere could not import the file.");
      // UNVERIFIED: that the item is in the project as soon as importFiles resolves; wait briefly if not.
      for (let attempt = 0; attempt < 20 && !source; attempt++) {
        source = await this.findImported(root, file, 4);
        if (!source) await sleep(250);
      }
      if (!source) throw new Error("The imported file did not appear in the project.");
    }
    this.imported.set(file, source);
    return source;
  }

  // ---------------------------------------------------------------- checkpoints

  /**
   * A checkpoint is a copy of the sequence kept in the project.
   * UNVERIFIED: how Premiere names the copy, and whether making it switches the open sequence.
   */
  private async cloneSequence(project: Project, sequence: Sequence, name: string): Promise<Sequence> {
    const before = new Set((await project.getSequences()).map((s) => s.guid.toString()));
    this.transact(project, "save checkpoint", () => [sequence.createCloneAction()]);
    const copy = (await project.getSequences()).find((s) => !before.has(s.guid.toString()));
    if (!copy) throw new Error("Premiere did not make a copy of the sequence.");
    try {
      const item = await copy.getProjectItem();
      this.transact(project, "name checkpoint", () => [item.createSetNameAction(name)]);
    } catch {
      /* the copy keeps the name Premiere gave it */
    }
    return copy;
  }

  async createCheckpoint(label: string): Promise<Checkpoint> {
    const { project, sequence } = await this.mustBeOpen();
    this.writing = true;
    try {
      const name = `${sequence.name} · checkpoint · ${label}`.slice(0, 200);
      const copy = await this.cloneSequence(project, sequence, name);
      const active = await project.getActiveSequence();
      if (!active || active.guid.toString() !== sequence.guid.toString()) await project.setActiveSequence(sequence);
      return { id: copy.guid.toString(), name };
    } finally {
      this.writing = false;
    }
  }

  /**
   * Going back to a checkpoint opens a fresh copy of it. The interface cannot put a saved
   * state back into the sequence that was edited, so that sequence stays in the project,
   * untouched, and the checkpoint itself can be returned to again.
   */
  async restoreCheckpoint(checkpointId: string): Promise<void> {
    const { project } = await this.active();
    if (!project) throw new Error("No project is open.");
    this.writing = true;
    try {
      const saved = (await project.getSequences()).find((s) => s.guid.toString() === checkpointId);
      if (!saved) throw new Error("That checkpoint is no longer in the project.");
      const restored = await this.cloneSequence(project, saved, `${saved.name.split(" · checkpoint · ")[0]} (restored)`.slice(0, 200));
      await project.openSequence(restored);
      if (!(await project.setActiveSequence(restored))) throw new Error("Premiere could not open the restored sequence.");
    } finally {
      this.writing = false;
    }
  }

  // ---------------------------------------------------------------- noticing changes

  onChange(listener: () => void): () => void {
    const { EventManager, Constants } = this.ppro;
    const cleanups: Array<() => void> = [];

    // Events Premiere does provide. UNVERIFIED: that global listeners receive these.
    const events = [
      Constants.SequenceEvent.ACTIVATED,
      Constants.SequenceEvent.CLOSED,
      Constants.SequenceEvent.SELECTION_CHANGED,
      Constants.ProjectEvent.ACTIVATED,
      Constants.ProjectEvent.CLOSED,
      Constants.ProjectEvent.OPENED,
      Constants.OperationCompleteEvent.EFFECT_DROP_COMPLETE,
    ];
    for (const event of events) {
      try {
        EventManager.addGlobalEventListener(event, listener);
        cleanups.push(() => EventManager.removeGlobalEventListener(event, listener));
      } catch {
        /* the poll below still catches the change */
      }
    }

    // Edits (move, trim, delete, insert) raise no event, so a cheap description of the timeline
    // (no effects) is compared on a timer. Changes to effect settings made by hand are therefore
    // picked up at the next full read, not immediately.
    let last = "";
    let busy = false;
    const timer = setInterval(async () => {
      if (busy || this.writing) return;
      busy = true;
      try {
        const { sequence } = await this.active();
        const fingerprint = sequence ? JSON.stringify(await this.readSequence(sequence, new Map(), false)) : "none";
        if (last && fingerprint !== last) listener();
        last = fingerprint;
      } catch {
        // Becoming unreadable, and readable again, are changes too.
        if (last && last !== "unreadable") listener();
        last = "unreadable";
      } finally {
        busy = false;
      }
    }, CHANGE_POLL_MS);
    cleanups.push(() => clearInterval(timer));

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }
}
