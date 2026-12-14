// A stand-in for the part of Premiere's UXP interface the adapter uses, for tests only.
//
// THIS IS NOT PREMIERE. It encodes our reading of Adobe's documentation and type definitions.
// A test that passes here shows the adapter is consistent with that reading (ids are tracked,
// steps happen in a workable order, results verify); it shows nothing about how Premiere
// itself behaves. The assumptions built into this file are the ones listed in
// docs/REAL_PREMIERE_CHECKLIST.md:
//   - set-start and set-end drag a clip's edge: the frames stay where they are
//   - move shifts a clip by an amount, which may be negative
//   - a copy made by the sequence editor keeps the clip's effects
//   - keyframe positions are in the clip's source time
//   - an overwrite edit one past the last track makes a new track
// It is also deliberately strict where Premiere's behaviour is unknown: actions may only be
// created inside lockedAccess, a selection only lives inside its callback, and two clips may
// never overlap. Those rules catch mistakes in the adapter, not facts about Premiere.
import type { premierepro } from "@adobe/premierepro";

export const TICKS = 254016000000;

export class FakeTime {
  readonly n: number;
  constructor(n: number) {
    this.n = Math.round(n);
  }
  get seconds(): number {
    return this.n / TICKS;
  }
  get ticks(): string {
    return String(this.n);
  }
  get ticksNumber(): number {
    return this.n;
  }
  add(other: FakeTime): FakeTime {
    return new FakeTime(this.n + other.n);
  }
  subtract(other: FakeTime): FakeTime {
    return new FakeTime(this.n - other.n);
  }
  divide(by: number): FakeTime {
    return new FakeTime(this.n / by);
  }
  multiply(by: number): FakeTime {
    return new FakeTime(this.n * by);
  }
  equals(other: FakeTime): boolean {
    return this.n === other.n;
  }
}
const time = (seconds: number) => new FakeTime(seconds * TICKS);

interface FakeAction {
  run(): void;
}

interface FakeKey {
  at: number; // ticks, source time
  value: unknown;
  mode: number;
}

const MODE = { BEZIER: 0, HOLD: 1, LINEAR: 2 };

export class FakeParam {
  readonly world: FakePremiere;
  readonly displayName: string;
  value: unknown;
  keys: FakeKey[] = [];
  varying = false;
  constructor(world: FakePremiere, displayName: string, value: unknown) {
    this.world = world;
    this.displayName = displayName;
    this.value = value;
  }
  private key(key: FakeKey) {
    return {
      position: new FakeTime(key.at),
      value: { value: key.value },
      getTemporalInterpolationMode: async () => key.mode,
      setTemporalInterpolationMode: async (mode: number) => ((key.mode = mode), true),
    };
  }
  isTimeVarying(): boolean {
    return this.varying;
  }
  async areKeyframesSupported(): Promise<boolean> {
    return true;
  }
  async getStartValue() {
    return { position: time(0), value: { value: this.keys[0]?.value ?? this.value } };
  }
  getKeyframeListAsTickTimes(): FakeTime[] {
    return this.keys.map((k) => new FakeTime(k.at));
  }
  getKeyframePtr(at: FakeTime) {
    const found = this.keys.find((k) => k.at === at.n);
    if (!found) throw new Error("fake: no keyframe at that time");
    return this.key(found);
  }
  createKeyframe(value: unknown) {
    if (typeof value !== typeof this.value) throw new Error("fake: value has the wrong type for this parameter");
    return { position: time(0), value: { value } };
  }
  createSetValueAction(keyframe: { value: { value: unknown } }): FakeAction {
    return this.world.action(() => {
      this.value = keyframe.value.value;
    });
  }
  createSetTimeVaryingAction(varying: boolean): FakeAction {
    return this.world.action(() => {
      this.varying = varying;
      if (!varying) this.keys = [];
    });
  }
  createAddKeyframeAction(keyframe: { position: FakeTime; value: { value: unknown } }): FakeAction {
    const at = keyframe.position.n;
    return this.world.action(() => {
      if (!this.varying) throw new Error("fake: the parameter is not time-varying");
      this.keys = [...this.keys.filter((k) => k.at !== at), { at, value: keyframe.value.value, mode: MODE.LINEAR }].sort((a, b) => a.at - b.at);
    });
  }
  createRemoveKeyframeAction(at: FakeTime): FakeAction {
    return this.world.action(() => {
      this.keys = this.keys.filter((k) => k.at !== at.n);
    });
  }
  createSetInterpolationAtKeyframeAction(at: FakeTime, mode: number): FakeAction {
    return this.world.action(() => {
      const found = this.keys.find((k) => k.at === at.n);
      if (!found) throw new Error("fake: no keyframe at that time");
      found.mode = mode;
    });
  }
  copy(): FakeParam {
    const next = new FakeParam(this.world, this.displayName, structuredClone(this.value));
    next.keys = this.keys.map((k) => ({ ...k }));
    next.varying = this.varying;
    return next;
  }
}

export class FakeComponent {
  readonly matchName: string;
  readonly displayName: string;
  readonly params: FakeParam[];
  constructor(matchName: string, displayName: string, params: FakeParam[]) {
    this.matchName = matchName;
    this.displayName = displayName;
    this.params = params;
  }
  async getMatchName() {
    return this.matchName;
  }
  async getDisplayName() {
    return this.displayName;
  }
  getParamCount() {
    return this.params.length;
  }
  getParam(index: number) {
    const param = this.params[index];
    if (!param) throw new Error("fake: no such parameter");
    return param;
  }
  copy(): FakeComponent {
    return new FakeComponent(this.matchName, this.displayName, this.params.map((p) => p.copy()));
  }
}

export interface FakeSource {
  name: string;
  type: number;
  path: string;
  duration: number;
  video: boolean;
  audio: boolean;
}

const TYPE_CLIP = 1;
const TYPE_BIN = 2;

export class FakeItem {
  readonly world: FakePremiere;
  track!: FakeTrack;
  name: string;
  start: number; // ticks
  end: number;
  inPoint: number;
  outPoint: number;
  disabled = false;
  selected = false;
  source: FakeSource | null;
  components: FakeComponent[];

  constructor(world: FakePremiere, name: string, start: number, end: number, sourceIn: number, source: FakeSource | null = null) {
    this.world = world;
    this.name = name;
    this.start = time(start).n;
    this.end = time(end).n;
    this.inPoint = time(sourceIn).n;
    this.outPoint = this.inPoint + (this.end - this.start);
    this.source = source;
    this.components = [];
  }
  async getName() {
    return this.name;
  }
  async getStartTime() {
    return new FakeTime(this.start);
  }
  async getEndTime() {
    return new FakeTime(this.end);
  }
  async getInPoint() {
    return new FakeTime(this.inPoint);
  }
  async getOutPoint() {
    return new FakeTime(this.outPoint);
  }
  async getDuration() {
    return new FakeTime(this.end - this.start);
  }
  async getSpeed() {
    return 1;
  }
  async isSpeedReversed() {
    return 0;
  }
  async isDisabled() {
    return this.disabled;
  }
  async getIsSelected() {
    return this.selected;
  }
  async isAdjustmentLayer() {
    return false;
  }
  async getTrackIndex() {
    return this.track.index;
  }
  async getMatchName() {
    return "";
  }
  async getProjectItem() {
    if (!this.source) throw new Error("fake: this item has no project item");
    return this.world.projectItem(this.source);
  }
  async getComponentChain() {
    const item = this;
    return {
      getComponentCount: () => item.components.length,
      getComponentAtIndex: (index: number) => {
        const component = item.components[index];
        if (!component) throw new Error("fake: no such component");
        return component;
      },
      createAppendComponentAction: (component: FakeComponent) => item.world.action(() => void item.components.push(component)),
      createRemoveComponentAction: (component: FakeComponent) =>
        item.world.action(() => {
          if (!item.components.includes(component)) throw new Error("fake: component is not on this clip");
          item.components = item.components.filter((c) => c !== component);
        }),
    };
  }
  createMoveAction(by: FakeTime): FakeAction {
    return this.world.action(() => {
      this.start += by.n;
      this.end += by.n;
      if (this.start < 0) throw new Error("fake: moved before the start of the sequence");
      this.track.check();
    });
  }
  createSetStartAction(at: FakeTime): FakeAction {
    return this.world.action(() => {
      this.inPoint += at.n - this.start;
      this.start = at.n;
      if (this.inPoint < 0 || this.start >= this.end) throw new Error("fake: invalid start");
      this.track.check();
    });
  }
  createSetEndAction(at: FakeTime): FakeAction {
    return this.world.action(() => {
      this.outPoint += at.n - this.end;
      this.end = at.n;
      if (this.end <= this.start) throw new Error("fake: invalid end");
      if (this.source && this.source.duration < Number.POSITIVE_INFINITY && this.outPoint > time(this.source.duration).n + 1) throw new Error("fake: no more source media");
      this.track.check();
    });
  }
  createSetDisabledAction(disabled: boolean): FakeAction {
    return this.world.action(() => void (this.disabled = disabled));
  }
  createSetNameAction(name: string): FakeAction {
    return this.world.action(() => void (this.name = name));
  }
  createAddVideoTransitionAction(transition: { matchName: string }, options: FakeTransitionOptions): FakeAction {
    return this.world.action(() => {
      const length = options.duration.n;
      const atStart = options.applyToStart;
      this.track.transitions = this.track.transitions.filter((t) => !(t.owner === this && t.atStart === atStart));
      this.track.transitions.push({ owner: this, atStart, matchName: transition.matchName, length });
    });
  }
  createRemoveVideoTransitionAction(position: number): FakeAction {
    return this.world.action(() => {
      this.track.transitions = this.track.transitions.filter((t) => !(t.owner === this && t.atStart === (position === 0)));
    });
  }
  copyTo(track: FakeTrack, by: number): FakeItem {
    const next = new FakeItem(this.world, this.name, 0, 1, 0, this.source);
    Object.assign(next, { start: this.start + by, end: this.end + by, inPoint: this.inPoint, outPoint: this.outPoint, disabled: this.disabled });
    next.components = this.components.map((c) => c.copy());
    track.add(next);
    return next;
  }
}

class FakeTransitionOptions {
  applyToStart = true;
  duration: FakeTime = time(1);
  forceSingleSided = false;
  transitionAlignment = 0;
  setApplyToStart(value: boolean) {
    this.applyToStart = value;
    return this;
  }
  setDuration(value: FakeTime) {
    this.duration = value;
    return this;
  }
  setForceSingleSided(value: boolean) {
    this.forceSingleSided = value;
    return this;
  }
  setTransitionAlignment(value: number) {
    this.transitionAlignment = value;
    return this;
  }
}

export class FakeTrack {
  readonly kind: "video" | "audio";
  readonly index: number;
  readonly name: string;
  items: FakeItem[] = [];
  transitions: Array<{ owner: FakeItem; atStart: boolean; matchName: string; length: number }> = [];
  muted = false;
  constructor(kind: "video" | "audio", index: number) {
    this.kind = kind;
    this.index = index;
    this.name = `${kind === "video" ? "V" : "A"}${index + 1}`;
  }
  add(item: FakeItem): FakeItem {
    item.track = this;
    this.items.push(item);
    this.check();
    return item;
  }
  check(): void {
    this.items.sort((a, b) => a.start - b.start);
    for (let i = 1; i < this.items.length; i++) {
      if (this.items[i]!.start < this.items[i - 1]!.end) throw new Error(`fake: clips overlap on ${this.name}`);
    }
  }
  async isMuted() {
    return this.muted;
  }
  async setMute(muted: boolean) {
    this.muted = muted;
    return true;
  }
  getTrackItems(type: number): unknown[] {
    if (type === 1) return [...this.items];
    if (type === 2) {
      return this.transitions.map((t) => {
        const start = t.atStart ? t.owner.start : t.owner.end - t.length;
        return {
          getStartTime: async () => new FakeTime(start),
          getEndTime: async () => new FakeTime(start + t.length),
          getName: async () => t.matchName.replace(/^.*\./, ""),
          getMatchName: async () => t.matchName,
        };
      });
    }
    return [];
  }
}

export class FakeSequence {
  readonly world: FakePremiere;
  readonly id: string;
  name: string;
  video: FakeTrack[] = [];
  audio: FakeTrack[] = [];
  markers: Array<{ name: string; type: string; start: number; duration: number }> = [];
  playhead = 0;
  readonly guid: { toString(): string };
  constructor(world: FakePremiere, name: string) {
    this.world = world;
    this.name = name;
    this.id = `seq-${world.nextId++}`;
    this.guid = { toString: () => this.id };
  }
  track(kind: "video" | "audio", index: number): FakeTrack {
    const list = kind === "video" ? this.video : this.audio;
    // An index one past the last track makes a new track (an assumption; see the header).
    if (index === list.length) list.push(new FakeTrack(kind, index));
    const track = list[index];
    if (!track) throw new Error("fake: no such track");
    return track;
  }
  async getFrameSize() {
    return { width: 1920, height: 1080 };
  }
  async getTimebase() {
    return String(TICKS / 30);
  }
  async getVideoTrackCount() {
    return this.video.length;
  }
  async getAudioTrackCount() {
    return this.audio.length;
  }
  async getVideoTrack(index: number) {
    return this.video[index]!;
  }
  async getAudioTrack(index: number) {
    return this.audio[index]!;
  }
  async getEndTime() {
    return new FakeTime(Math.max(0, ...[...this.video, ...this.audio].flatMap((t) => t.items.map((i) => i.end))));
  }
  async getPlayerPosition() {
    return time(this.playhead);
  }
  async setPlayerPosition(at: FakeTime) {
    this.playhead = at.seconds;
    return true;
  }
  setSelection(selection: FakeSelection): boolean {
    if (!selection.alive) throw new Error("fake: the selection was used outside its callback");
    for (const item of [...this.video, ...this.audio].flatMap((t) => t.items)) item.selected = selection.items.includes(item);
    return true;
  }
  async getProjectItem() {
    return { name: this.name, type: TYPE_CLIP, createSetNameAction: (name: string) => this.world.action(() => void (this.name = name)) };
  }
  createCloneAction(): FakeAction {
    return this.world.action(() => {
      const copy = new FakeSequence(this.world, `${this.name} Copy`);
      for (const kind of ["video", "audio"] as const) {
        for (const track of kind === "video" ? this.video : this.audio) {
          const target = copy.track(kind, track.index);
          target.muted = track.muted;
          const twins = new Map<FakeItem, FakeItem>();
          for (const item of track.items) twins.set(item, item.copyTo(target, 0));
          target.transitions = track.transitions.map((t) => ({ ...t, owner: twins.get(t.owner)! }));
        }
      }
      copy.markers = this.markers.map((m) => ({ ...m }));
      this.world.sequences.push(copy);
    });
  }
}

class FakeSelection {
  items: FakeItem[] = [];
  alive = true;
  addItem(item: FakeItem) {
    this.items.push(item);
    return true;
  }
}

const EFFECTS: Record<string, { name: string; params: Array<[string, unknown]> }> = {
  "AE.ADBE Gaussian Blur 2": { name: "Gaussian Blur", params: [["Blurriness", 0], ["Repeat Edge Pixels", false]] },
  "AE.ADBE Lumetri": { name: "Lumetri Color", params: [["Exposure", 0], ["Tint Colour", { red: 1, green: 1, blue: 1, alpha: 1 }]] },
};
const TRANSITIONS = ["AE.ADBE Cross Dissolve New", "AE.ADBE Dip To Black"];

export class FakePremiere {
  nextId = 1;
  locked = false;
  projectName = "Fake Project";
  sequences: FakeSequence[] = [];
  active: FakeSequence | null = null;
  /** what the root of the project holds: bins and imported files */
  root: Array<FakeSource | { name: string; type: number; children: FakeSource[] }> = [];
  /** undo labels of every transaction that ran, in order */
  undoLabels: string[] = [];
  /** how long files are when imported, by path; anything else is 5 seconds */
  durations: Record<string, number> = {};
  private handles = new Map<FakeSource, object>();
  private listeners = new Map<unknown, Set<() => void>>();

  action(run: () => void): FakeAction {
    if (!this.locked) throw new Error("fake: an action was created outside lockedAccess");
    return { run };
  }

  intrinsic(kind: "video" | "audio"): FakeComponent[] {
    if (kind === "audio") return [new FakeComponent("Internal Volume Stereo", "Volume", [new FakeParam(this, "Level", 0)])];
    return [
      new FakeComponent("AE.ADBE Motion", "Motion", [new FakeParam(this, "Position", { x: 0.5, y: 0.5 }), new FakeParam(this, "Scale", 100)]),
      new FakeComponent("AE.ADBE Opacity", "Opacity", [new FakeParam(this, "Opacity", 100)]),
    ];
  }

  /** Adds a clip to the active sequence, for setting up a test. */
  clip(kind: "video" | "audio", trackIndex: number, name: string, start: number, end: number, sourceIn = 0): FakeItem {
    const sequence = this.active ?? this.open("Fake Sequence");
    const source: FakeSource = { name, type: TYPE_CLIP, path: `C:\\footage\\${name}`, duration: Number.POSITIVE_INFINITY, video: kind === "video", audio: kind === "audio" };
    const item = new FakeItem(this, name, start, end, sourceIn, source);
    item.components = this.intrinsic(kind);
    return sequence.track(kind, trackIndex).add(item);
  }

  open(name: string): FakeSequence {
    const sequence = new FakeSequence(this, name);
    this.sequences.push(sequence);
    this.active = sequence;
    return sequence;
  }

  projectItem(source: FakeSource): object {
    let handle = this.handles.get(source);
    if (!handle) {
      handle = { name: source.name, type: source.type, source };
      this.handles.set(source, handle);
    }
    return handle;
  }

  emit(event: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener();
  }

  private folder(children: () => Array<FakeSource | { name: string; type: number; children: FakeSource[] }>, addBin: ((name: string) => void) | null) {
    return {
      getItems: async () => children().map((child) => ("children" in child ? { name: child.name, type: TYPE_BIN, bin: child } : this.projectItem(child))),
      createBinAction: (name: string) =>
        this.action(() => {
          if (!addBin) throw new Error("fake: bins inside bins are not modelled");
          addBin(name);
        }),
    };
  }

  /** The object the adapter is given in place of require("premierepro"). */
  api(): premierepro {
    const world = this;
    const project = {
      get name() {
        return world.projectName;
      },
      guid: { toString: () => "project-1" },
      getActiveSequence: async () => world.active,
      getSequences: async () => [...world.sequences],
      setActiveSequence: async (sequence: FakeSequence) => ((world.active = sequence), true),
      openSequence: async (_sequence: FakeSequence) => true,
      getRootItem: async () => world.folder(() => world.root, (name) => void world.root.push({ name, type: TYPE_BIN, children: [] })),
      importFiles: async (paths: string[], _suppressUI: boolean, bin?: { bin?: { children: FakeSource[] } }) => {
        for (const path of paths) {
          const name = path.replace(/^.*[\\/]/, "");
          const sound = /\.(wav|mp3|m4a|aac|flac|ogg)$/i.test(name);
          const picture = /\.(png|jpe?g|webp|gif)$/i.test(name);
          const source: FakeSource = { name, type: TYPE_CLIP, path, duration: picture ? Number.POSITIVE_INFINITY : world.durations[path] ?? 5, video: !sound, audio: !picture };
          if (bin?.bin) bin.bin.children.push(source);
          else world.root.push(source);
        }
        return true;
      },
      lockedAccess: (callback: () => void) => {
        if (world.locked) throw new Error("fake: lockedAccess is already held");
        world.locked = true;
        try {
          callback();
        } finally {
          world.locked = false;
        }
      },
      executeTransaction: (callback: (compound: { addAction(action: FakeAction): boolean }) => void, label?: string) => {
        if (!world.locked) throw new Error("fake: executeTransaction outside lockedAccess");
        const actions: FakeAction[] = [];
        callback({ addAction: (action) => (actions.push(action), true) });
        for (const action of actions) action.run();
        world.undoLabels.push(label ?? "");
        return true;
      },
    };

    const editor = (sequence: FakeSequence) => ({
      createRemoveItemsAction: (selection: FakeSelection, ripple: boolean, mediaType: number) => {
        if (!selection.alive) throw new Error("fake: the selection was used outside its callback");
        const items = [...selection.items];
        return world.action(() => {
          if (ripple) throw new Error("fake: ripple is not modelled");
          for (const item of items) {
            if ((mediaType === 2 && item.track.kind !== "video") || (mediaType === 3 && item.track.kind !== "audio")) continue;
            item.track.transitions = item.track.transitions.filter((t) => t.owner !== item);
            item.track.items = item.track.items.filter((i) => i !== item);
          }
        });
      },
      createOverwriteItemAction: (handle: { source: FakeSource }, at: FakeTime, videoIndex: number, audioIndex: number) =>
        world.action(() => {
          const source = handle.source;
          const length = Number.isFinite(source.duration) ? source.duration : 5; // stills come in at a default length
          for (const kind of ["video", "audio"] as const) {
            if (!source[kind]) continue;
            const item = new FakeItem(world, source.name, at.seconds, at.seconds + length, 0, source);
            item.components = world.intrinsic(kind);
            sequence.track(kind, kind === "video" ? videoIndex : audioIndex).add(item);
          }
        }),
      createCloneTrackItemAction: (item: FakeItem, by: FakeTime, videoUp: number, audioUp: number, _alignToVideo: boolean, isInsert: boolean) =>
        world.action(() => {
          if (isInsert) throw new Error("fake: insert copies are not modelled");
          const kind = item.track.kind;
          item.copyTo(sequence.track(kind, item.track.index + (kind === "video" ? videoUp : audioUp)), by.n);
        }),
    });

    const markers = (sequence: FakeSequence) => ({
      getMarkers: () =>
        sequence.markers.map((marker) => ({
          marker,
          getName: () => marker.name,
          getType: () => marker.type,
          getStart: () => time(marker.start),
          getDuration: () => time(marker.duration),
        })),
      createAddMarkerAction: (name: string, type: string, start: FakeTime, duration: FakeTime) => world.action(() => void sequence.markers.push({ name, type, start: start.seconds, duration: duration.seconds })),
      createRemoveMarkerAction: (handle: { marker: object }) => world.action(() => void (sequence.markers = sequence.markers.filter((m) => m !== handle.marker))),
    });

    const events = {
      addGlobalEventListener: (event: unknown, listener: () => void) => {
        if (!world.listeners.has(event)) world.listeners.set(event, new Set());
        world.listeners.get(event)!.add(listener);
      },
      removeGlobalEventListener: (event: unknown, listener: () => void) => void world.listeners.get(event)?.delete(listener),
    };

    const api = {
      Project: { getActiveProject: async () => project },
      TickTime: { createWithSeconds: time, TIME_ZERO: time(0) },
      PointF: function PointF(this: { x: number; y: number }, x = 0, y = 0) {
        this.x = x;
        this.y = y;
      },
      AddTransitionOptions: FakeTransitionOptions,
      Keyframe: { INTERPOLATION_MODE_BEZIER: MODE.BEZIER, INTERPOLATION_MODE_HOLD: MODE.HOLD, INTERPOLATION_MODE_LINEAR: MODE.LINEAR },
      ProjectItem: { TYPE_BIN, TYPE_CLIP },
      ClipProjectItem: {
        cast: (handle: { source?: FakeSource }) => {
          if (!handle.source) throw new Error("fake: not a clip");
          const source = handle.source;
          return { getMediaFilePath: async () => source.path };
        },
      },
      FolderItem: { cast: (handle: { bin: { children: FakeSource[] } }) => world.folder(() => handle.bin.children, null) },
      SequenceEditor: { getEditor: editor },
      TrackItemSelection: {
        createEmptySelection: (callback: (selection: FakeSelection) => void) => {
          const selection = new FakeSelection();
          try {
            callback(selection);
          } finally {
            selection.alive = false;
          }
          return true;
        },
      },
      Markers: { getMarkers: async (sequence: FakeSequence) => markers(sequence) },
      VideoFilterFactory: {
        getMatchNames: async () => Object.keys(EFFECTS),
        getDisplayNames: async () => Object.values(EFFECTS).map((e) => e.name),
        createComponent: async (matchName: string) => {
          const effect = EFFECTS[matchName];
          if (!effect) throw new Error("fake: unknown effect");
          return new FakeComponent(matchName, effect.name, effect.params.map(([name, value]) => new FakeParam(world, name, structuredClone(value))));
        },
      },
      TransitionFactory: {
        getVideoTransitionMatchNames: async () => [...TRANSITIONS],
        createVideoTransition: (matchName: string) => {
          if (!TRANSITIONS.includes(matchName)) throw new Error("fake: unknown transition");
          return { matchName };
        },
      },
      EventManager: events,
      Exporter: {},
      EncoderManager: {},
      Transcript: {},
      Constants: {
        TrackItemType: { EMPTY: 0, CLIP: 1, TRANSITION: 2, PREVIEW: 3, FEEDBACK: 4 },
        MediaType: { ANY: 0, DATA: 1, VIDEO: 2, AUDIO: 3 },
        TransitionPosition: { START: 0, END: 1 },
        SequenceEvent: { ACTIVATED: "seq.activated", CLOSED: "seq.closed", SELECTION_CHANGED: "seq.selection" },
        ProjectEvent: { OPENED: "proj.opened", CLOSED: "proj.closed", ACTIVATED: "proj.activated" },
        OperationCompleteEvent: { EFFECT_DROP_COMPLETE: "op.effectDrop" },
      },
    };
    return api as unknown as premierepro;
  }
}
