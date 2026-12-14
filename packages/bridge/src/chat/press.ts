// The Tools view: pressing a tool does its job, with nothing to type.
//
// Jobs that need no judgement are done here, step by step, with the same tools Claude uses and
// without Claude, so they are quick, cost nothing and work without an account. Everything else
// is handed to Claude as a finished order (see `orderFor`).
//
// The press is the person's own yes: a job may remove pieces without asking again. Every change
// still goes through the same checks and gets a checkpoint, and Undo takes the whole job back.
import { allClips, locateClip } from "@vibe/protocol";
import type { Clip, HistoryRecord, Operation, Plan, Question, SequenceSnapshot } from "@vibe/protocol";
import { buildEngineTools, runEngineTool } from "../engines/tools.ts";
import type { EngineToolDeps } from "../engines/tools.ts";
import type { SpeechQuality } from "../analysis/speech.ts";
import type { PlanManager } from "../plans/manager.ts";

/** The job ends here, with this said to the person. Not a crash. */
export class Halt extends Error {}

/** What the job did, in a sentence the interface can translate (ui/src/i18n/phrases.ts). */
export type Outcome = { said: string } | { ask: Question[]; next: (answers: number[]) => Recipe };
export type Recipe = (job: Job) => Promise<Outcome>;

export interface JobDeps {
  tools: EngineToolDeps;
  plans: PlanManager;
  signal: AbortSignal;
  activity(text: string): void;
  /** the newest attached subtitle file, if there is one */
  subtitleFile(): { id: string; name: string } | null;
  setListener(quality: SpeechQuality): void;
  /** Takes back the newest change that can be. Its title; "" when that failed; null when there is none. */
  undoLast(): Promise<string | null>;
  canDownload: boolean;
}

const NO_SEQUENCE = "No sequence is open in Premiere.";
const SELECT_FIRST = "Select a clip on the timeline first, then press the tool again.";
const NOTHING_HERE = "There is no clip under the playhead. Move it onto a clip, or select one.";

export class Job {
  readonly records: HistoryRecord[] = [];
  readonly deps: JobDeps;
  private waiting: Plan | null = null;
  private readonly toolDeps: EngineToolDeps;

  constructor(deps: JobDeps) {
    this.deps = deps;
    this.toolDeps = {
      ...deps.tools,
      autonomy: () => "auto",
      // short waits, so that Stop works and progress shows
      transcribeWaitMs: 2000,
      renderWaitMs: 2000,
      onEdit: (record) => void this.records.push(record),
      onConfirm: (plan) => void (this.waiting = plan),
      // thirty cleaned pieces would be thirty cards; the one line that follows says it
      onAssets: () => {},
    };
  }

  get sequence(): SequenceSnapshot {
    const sequence = this.deps.tools.context.snapshot?.sequence;
    if (!sequence) throw new Halt(NO_SEQUENCE);
    return sequence;
  }

  get playhead(): number {
    return Math.max(0, this.deps.tools.context.playheadSeconds);
  }

  private check(): void {
    if (this.deps.signal.aborted) throw new Halt("Stopped. Changes already made stay; each has its own Undo.");
  }

  /** Premiere has told us about its last change. */
  async settled(): Promise<void> {
    for (let i = 0; i < 100 && this.deps.tools.context.dirty; i++) await new Promise((resolve) => setTimeout(resolve, 100));
    this.check();
  }

  /** Calls one of Claude's tools. A tool that says it is still working is called again until it has finished. */
  async call(registryName: string, input: Record<string, unknown>): Promise<{ ok: boolean; summary: string; data: Record<string, unknown> }> {
    for (;;) {
      await this.settled();
      const tool = buildEngineTools(this.toolDeps).find((one) => one.registryName === registryName);
      if (!tool) throw new Halt("This tool cannot be used right now.");
      this.deps.activity(tool.activity);
      const result = await runEngineTool(tool, input);
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(result.text) as Record<string, unknown>;
      } catch {
        /* a sentence, not data */
      }
      if (typeof data.status === "string" && data.status.startsWith("STILL")) {
        this.check();
        continue;
      }
      return { ok: !result.isError, summary: result.summary, data };
    }
  }

  /** Changes the timeline. Removals run too: the person pressed the button that does this. */
  async edit(title: string, change: { operations: Operation[] } | { prepared: string }): Promise<void> {
    await this.settled();
    this.deps.activity("Editing the timeline");
    this.waiting = null;
    const result = await this.call("timeline.edit", { title, ...change, ...("operations" in change ? { snapshotVersion: this.deps.tools.context.snapshot!.version } : {}) });
    if (!result.ok) {
      // Premiere's own reason says more than "failed"
      const why = this.records.at(-1)?.operations.find((step) => step.error)?.error;
      throw new Halt(why ?? result.summary.replace(/^Edit refused: /, ""));
    }
    const plan = this.waiting as Plan | null;
    if (plan) this.records.push(await this.deps.plans.approve(plan.id, plan.revision, undefined, true));
    const last = this.records.at(-1);
    if (last && last.status !== "executed") throw new Halt(last.operations.find((step) => step.error)?.error ?? last.note ?? "The change did not finish as expected.");
  }

  can(operation: Operation): boolean {
    return this.deps.plans.problems([operation]).length === 0;
  }

  selected(): Clip[] {
    return allClips(this.sequence).filter((clip) => clip.selected);
  }

  /** The selected clips, or else the ones under the playhead. */
  pointedAt(): Clip[] {
    const selected = this.selected();
    const clips = selected.length > 0 ? selected : allClips(this.sequence).filter((clip) => clip.start <= this.playhead + 1e-6 && clip.end > this.playhead + 1e-6);
    if (clips.length === 0) throw new Halt(NOTHING_HERE);
    return clips;
  }

  /** What a clip was recorded as: a cleaned copy counts as its recording. Null for graphics and library files. */
  recordingOf(clip: Clip): string | null {
    if (!clip.mediaPath || clip.disabled || clip.kind === "graphic" || clip.kind === "adjustment") return null;
    if (this.deps.tools.graphics?.byFile(clip.mediaPath)) return null;
    const asset = this.deps.tools.assets?.byFile(clip.mediaPath);
    return asset ? (asset.cleanedFrom?.file.toLowerCase() ?? null) : clip.mediaPath.toLowerCase();
  }

  /**
   * The recordings a job is about: of the selected clips; with nothing selected, every recording
   * whose picture and sound are both on the timeline (the footage, not the music); else every sound.
   */
  recordings(): string[] {
    const { videoTracks, audioTracks } = this.sequence;
    const of = (clips: Clip[]) => new Set(clips.flatMap((clip) => this.recordingOf(clip) ?? []));
    const selected = of(this.selected());
    if (selected.size > 0) return [...selected];
    const heard = of(audioTracks.filter((track) => !track.muted).flatMap((track) => track.clips));
    const seen = of(videoTracks.flatMap((track) => track.clips));
    const both = [...heard].filter((file) => seen.has(file));
    const found = both.length > 0 ? both : [...heard, ...[...seen].filter((file) => !heard.has(file))];
    if (found.length === 0) throw new Halt("No clip on the timeline has footage that can be read.");
    return found;
  }

  clipOf(recording: string): Clip | undefined {
    return allClips(this.sequence).find((clip) => this.recordingOf(clip) === recording && clip.speed === 1 && !clip.reversed);
  }

  /** Tries `work`; when it needs an empty track and this Premiere can add one, adds it and tries once more. */
  async withTrack(kind: "video" | "audio", work: () => Promise<{ ok: boolean; summary: string; data: Record<string, unknown> }>) {
    const first = await work();
    const add: Operation = { type: "track.add", trackKind: kind, count: 1 };
    if (first.ok || !/^No free /.test(first.summary) || !this.can(add)) return first;
    await this.edit("Add a track", { operations: [add] });
    return work();
  }
}

const seconds = (n: number) => String(Math.round(n * 10) / 10);

// ---------- the jobs ----------

const cutPauses: Recipe = async (job) => {
  let pauses = 0;
  let gone = 0;
  let problem: string | null = null;
  for (const recording of job.recordings()) {
    // Background noise can hide the pauses: when nothing is found, listen once more a little less strictly.
    let quieterThanDb = -35;
    let found = false;
    for (let pass = 0; pass < 60; pass++) {
      await job.settled();
      const clip = job.clipOf(recording);
      if (!clip) break;
      const plan = await job.call("cleanup.plan", { clipId: clip.id, quieterThanDb });
      if (!plan.ok) {
        problem = plan.summary;
        break;
      }
      if (plan.data.stage === "nothing") {
        if (plan.data.tooMany === true) {
          problem = "Pauses were found, but the timeline has too many clips to cut them in one edit.";
          break;
        }
        if (found || quieterThanDb === -30) break;
        quieterThanDb = -30;
        continue;
      }
      found = true;
      const removing = plan.data.stage === "remove";
      await job.edit(removing ? "Remove the pauses" : "Cut at the pauses", { prepared: String(plan.data.preparedEdit) });
      if (removing) {
        pauses += Number(plan.data.pauses ?? 0);
        gone += Number(plan.data.seconds ?? 0);
      }
    }
  }
  if (pauses === 0) return { said: problem ?? "No pauses were found to cut." };
  return { said: `${pauses} pauses cut, ${seconds(gone)} seconds shorter.` };
};

const markBeats: Recipe = async (job) => {
  // Music first: a sound on the timeline that has no picture. Else the footage itself.
  const { videoTracks, audioTracks } = job.sequence;
  const pictured = new Set(videoTracks.flatMap((track) => track.clips).map((clip) => clip.mediaPath?.toLowerCase()));
  const sounds = audioTracks.filter((track) => !track.muted).flatMap((track) => track.clips).filter((clip) => clip.mediaPath && !clip.disabled);
  const selected = sounds.filter((clip) => clip.selected);
  const music = sounds.filter((clip) => !pictured.has(clip.mediaPath!.toLowerCase()));
  // A recording with several sound tracks lies on the timeline several times over: one of them is enough.
  const seen = new Set<string>();
  const clips = (selected.length > 0 ? selected : music.length > 0 ? music : sounds).filter((clip) => {
    const place = `${clip.mediaPath!.toLowerCase()}|${clip.start.toFixed(2)}|${clip.sourceIn.toFixed(2)}`;
    return !seen.has(place) && seen.add(place);
  });
  if (clips.length === 0) throw new Halt("There is no sound on the timeline.");
  const hits: Array<{ at: number; loudnessDb: number }> = [];
  for (const clip of clips.slice(0, 20)) {
    const heard = await job.call("media.sounds", { clipId: clip.id });
    if (heard.ok) hits.push(...((heard.data.suddenSoundsAt as typeof hits | undefined) ?? []));
  }
  const strongest = hits
    .sort((a, b) => b.loudnessDb - a.loudnessDb)
    .filter((hit, i, all) => !all.slice(0, i).some((louder) => Math.abs(louder.at - hit.at) < 0.04))
    .slice(0, 100)
    .sort((a, b) => a.at - b.at);
  if (strongest.length === 0) return { said: "No clear beats were found." };
  await job.edit("Mark the beats", { operations: strongest.map((hit, i) => ({ type: "marker.add", name: `Beat ${i + 1}`, start: hit.at, duration: 0, markerType: "Comment" })) });
  return { said: `${strongest.length} beats marked.` };
};

const cleanSound: Recipe = async (job) => {
  const files = new Set(job.recordings());
  const picked = job.selected().length > 0;
  // one cleaned copy per piece on the timeline; two microphones side by side are one piece
  const places = new Map<string, Clip>();
  for (const track of job.sequence.audioTracks) {
    if (track.muted) continue;
    for (const clip of track.clips) {
      const recording = job.recordingOf(clip);
      if (!recording || !files.has(recording) || (picked && !clip.selected && !job.selected().some((one) => one.start === clip.start && one.mediaPath === clip.mediaPath))) continue;
      if (job.deps.tools.assets?.byFile(clip.mediaPath!)) continue; // is a cleaned copy already
      places.set(`${recording}|${clip.start}|${clip.end}`, clip);
    }
  }
  const pieces = [...places.values()].sort((a, b) => a.start - b.start);
  if (pieces.length === 0) throw new Halt("There is no recorded sound to clean.");
  if (pieces.length > 40) throw new Halt("There are too many pieces to clean in one go. Select the ones you want, then press the tool again.");
  let done = 0;
  let problem: string | null = null;
  for (const { mediaPath, start } of pieces) {
    await job.settled();
    const now = () => job.sequence.audioTracks.flatMap((track) => track.clips).find((clip) => clip.mediaPath === mediaPath && Math.abs(clip.start - start) < 1e-3 && !clip.disabled);
    const made = await job.withTrack("audio", () => job.call("audio.clean", { clipId: now()?.id ?? "gone", strength: "medium" }));
    if (!made.ok) {
      problem = made.summary;
      continue;
    }
    await job.edit("Use the cleaned sound", { prepared: String(made.data.preparedEdit) });
    done++;
  }
  return { said: done > 0 ? `Sound cleaned in ${done} clips. The original is kept, switched off.` : (problem ?? "There is no recorded sound to clean.") };
};

const zooms: Recipe = async (job) => {
  const pictures = job.sequence.videoTracks.flatMap((track) => track.clips.map((clip) => ({ clip, track }))).filter(({ clip }) => !clip.disabled && clip.kind !== "adjustment");
  const selected = pictures.filter(({ clip }) => clip.selected);
  // With nothing selected: the footage itself, on the lowest track that has any.
  const main = pictures.find(({ clip }) => job.recordingOf(clip))?.track.index;
  const clips = (selected.length > 0 ? selected : pictures.filter(({ clip, track }) => track.index === main && clip.end - clip.start >= 1)).slice(0, 100).map(({ clip }) => clip);
  if (clips.length === 0) throw new Halt("There is no picture on the timeline to zoom.");
  const prepared: Operation[] = [];
  for (const clip of clips) {
    const plan = await job.call("motion.plan", { clipId: clip.id, preset: "slow-zoom" });
    if (plan.ok) prepared.push(...(job.deps.tools.prepared.get(String(plan.data.preparedEdit))?.operations ?? []));
  }
  if (prepared.length === 0) throw new Halt("Those clips have no size setting that can be animated.");
  await job.edit("Slow zoom", { operations: prepared });
  return { said: `Slow zoom on ${prepared.length} clips.` };
};

/** What can come out. All of it is Premiere's own text. */
const RESULTS = [
  { id: "track", label: "Editable in Premiere", detail: "A caption track you can correct in Premiere" },
  { id: "word", label: "One big word", detail: "For Shorts and Reels" },
  { id: "plain", label: "Plain line", detail: "Simple subtitles on the picture" },
  { id: "file", label: "Only a subtitle file", detail: "SRT, for YouTube" },
  { id: "highlight", label: "Highlighted word", detail: "The word being said changes colour" },
  { id: "fill", label: "Filling line", detail: "Words change colour as they are said" },
] as const;

/** Captions are the one job that asks first: who should listen, and what should come out. */
const captions: Recipe = async (job) => {
  const { speech } = job.deps.tools;
  const file = job.deps.subtitleFile();
  const listeners: Array<{ id: "fast" | "accurate" | "premiere" | "file"; label: string; detail: string }> = [
    ...(file ? [{ id: "file" as const, label: "The attached subtitle file", detail: file.name.slice(0, 160) }] : []),
    { id: "fast", label: "Whisper, fast", detail: speech?.available() ? "On this computer, free" : "Not set up" },
    ...(speech?.accurate() ? [{ id: "accurate" as const, label: "Whisper, most accurate", detail: "On this computer, free, slower. Best for Arabic and names" }] : speech?.available() && job.deps.canDownload ? [{ id: "accurate" as const, label: "Whisper, most accurate", detail: "Needs a 3.1 GB download first, in Settings" }] : []),
    { id: "premiere", label: "Premiere's own transcription", detail: "You transcribe in Premiere and attach the SRT file here" },
  ];
  return {
    ask: [
      { question: "Who should listen to the speech?", several: false, options: listeners.map(({ label, detail }) => ({ label, detail })) },
      {
        question: "What should come out?",
        several: false,
        options: [
          ...RESULTS.map(({ label, detail }) => ({ label, detail })),
        ],
      },
    ],
    next: ([who = 0, what = 0]) => makeCaptions(listeners[who]?.id ?? "fast", what, file?.id ?? null),
  };
};

const makeCaptions = (listener: "fast" | "accurate" | "premiere" | "file", chosen: number, fileId: string | null): Recipe => async (job) => {
  const what = RESULTS[chosen]?.id ?? "track";
  if (listener === "premiere") {
    return { said: "In Premiere: open Window, Text, Transcript, and transcribe the sequence. Create captions from it and export them as an SRT file. Attach that file in the chat, then press this tool again. Premiere does not let a panel like this one start its transcription." };
  }
  if (listener === "accurate" && !job.deps.tools.speech?.accurate()) return { said: "The accurate model is not on this computer yet. Download it under Settings, This computer, then press this tool again." };
  if (listener === "fast" && !job.deps.tools.speech?.available()) return { said: "It is not set up on this computer (see the setup guide)." };
  if (listener !== "file") job.deps.setListener(listener);
  if (what === "file" && listener !== "file") return exportSubtitles(job);
  if (what === "file") return { said: "That file is already a subtitle file. Choose another result to put it on the timeline." };
  if (what === "track") {
    let ref = fileId;
    if (listener !== "file") {
      const written = await job.call("captions.export", { format: "srt" });
      if (!written.ok) throw new Halt(written.summary);
      ref = String(written.data.file);
    }
    const place: Operation = { type: "captions.place", ref: ref!, start: 0 };
    await job.edit("Add a caption track", { operations: [place] });
    return { said: "The captions are on a caption track. Read them through once." };
  }
  const picked = job.selected().filter((clip) => job.recordingOf(clip));
  const vertical = job.sequence.height > job.sequence.width;
  const source = listener === "file" ? { attachmentId: fileId! } : picked.length > 0 && new Set(picked.map((clip) => clip.start)).size === 1 ? { clipId: picked.find((clip) => locateClip(job.sequence, clip.id)?.kind === "video")?.id ?? picked[0]!.id } : {};
  // Long captions come in parts; each part is an edit of its own, and one Undo takes back all of them.
  let lines = 0;
  for (let from: number | undefined; ; ) {
    const made = await job.withTrack("video", () => job.call("captions.make", { ...source, style: what, as: "texts", ...(from !== undefined ? { fromSeconds: from } : {}), ...(what === "plain" && !vertical ? {} : { maxCharsPerLine: vertical ? 20 : 30 }) }));
    if (!made.ok) throw new Halt(made.summary);
    if (from === undefined) lines = Number(made.data.lines);
    await job.edit("Add captions", { prepared: String(made.data.preparedEdit) });
    const next = made.data.continueFrom;
    if (typeof next !== "number" || next <= (from ?? -1)) break;
    from = next;
  }
  return { said: `${lines} caption lines added. Read them through once.` };
};

const exportSubtitles: Recipe = async (job) => {
  const written = await job.call("captions.export", { format: "srt" });
  if (!written.ok) throw new Halt(written.summary);
  return { said: "The subtitle file is ready. Read it through once." };
};

const openTranscript: Recipe = async (job) => {
  const recording = job.recordings()[0]!;
  const opened = await job.call("transcript.open", { clipId: job.clipOf(recording)?.id ?? job.pointedAt()[0]!.id });
  if (!opened.ok) throw new Halt(opened.summary);
  return { said: "The transcript is open. Correct a line and save it." };
};

/** A job that is one edit of the clips pointed at. */
const onClips =
  (title: string, said: (count: number) => string, make: (clip: Clip, job: Job) => Operation | null, only: "selected" | "pointed" = "pointed"): Recipe =>
  async (job) => {
    const clips = only === "selected" ? job.selected() : job.pointedAt();
    if (clips.length === 0) throw new Halt(SELECT_FIRST);
    const operations = clips.flatMap((clip) => make(clip, job) ?? []);
    if (operations.length === 0) throw new Halt(NOTHING_HERE);
    await job.edit(title, { operations });
    return { said: said(operations.length) };
  };

const edits = (title: string, said: string, make: (job: Job) => Operation[]): Recipe => async (job) => {
  await job.edit(title, { operations: make(job) });
  return { said };
};

const DONE = "Done.";

/** Keyed by tool name, or `workflow:` and the workflow's id. */
export const RECIPES: Record<string, Recipe> = {
  "workflow:cleanup": cutPauses,
  "cleanup.plan": cutPauses,
  "media.silence": cutPauses,
  "workflow:captions": captions,
  "captions.make": captions,
  "captions.place": captions,
  "captions.export": exportSubtitles,
  "transcript.open": openTranscript,
  "media.transcribe": openTranscript,
  "workflow:sync": markBeats,
  "media.sounds": markBeats,
  "workflow:sound": cleanSound,
  "audio.clean": cleanSound,
  "workflow:zoom": zooms,
  "motion.plan": zooms,
  "clip.split": onClips("Cut at the playhead", (n) => `${n} clips cut at the playhead.`, (clip, job) => (job.playhead > clip.start + 1e-3 && job.playhead < clip.end - 1e-3 ? { type: "clip.split", clipId: clip.id, at: job.playhead } : null)),
  "clip.remove": onClips("Remove the selected clips", (n) => `${n} clips removed.`, (clip) => ({ type: "clip.remove", clipId: clip.id }), "selected"),
  "clip.setDisabled": async (job) => {
    const on = job.pointedAt().some((clip) => !clip.disabled);
    return onClips(on ? "Switch clips off" : "Switch clips on", (n) => (on ? `${n} clips switched off.` : `${n} clips switched on.`), (clip) => ({ type: "clip.setDisabled", clipId: clip.id, disabled: on }))(job);
  },
  "marker.add": edits("Add a marker", "A marker was added at the playhead.", (job) => [{ type: "marker.add", name: `Marker ${job.sequence.markers.length + 1}`, start: job.playhead, duration: 0, markerType: "Comment" }]),
  "marker.remove": async (job) => {
    const nearest = [...job.sequence.markers].sort((a, b) => Math.abs(a.start - job.playhead) - Math.abs(b.start - job.playhead))[0];
    if (!nearest) throw new Halt("There are no markers on the timeline.");
    await job.edit("Remove a marker", { operations: [{ type: "marker.remove", name: nearest.name, start: nearest.start }] });
    return { said: "The marker nearest to the playhead was removed." };
  },
  "timeline.undo": async (job) => {
    const undone = await job.deps.undoLast();
    if (undone === "") throw new Halt("That could not be undone.");
    return { said: undone === null ? "There is nothing to undo." : "The last change was undone." };
  },
  "track.add": edits("Add tracks", "One video track and one audio track were added.", () => [{ type: "track.add", trackKind: "video", count: 1 }, { type: "track.add", trackKind: "audio", count: 1 }]),
  "sequence.duplicate": edits("Copy the sequence", DONE, (job) => [{ type: "sequence.duplicate", name: `${job.sequence.name} copy`.slice(0, 200) }]),
  "playback.control": async (job) => {
    const played = await job.call("playback.control", { playing: true });
    if (!played.ok) throw new Halt(played.summary);
    return { said: "Playing." };
  },
};

/** A few tools need a word more than their description to be done without anybody typing. */
export const HINTS: Record<string, string> = {
  "workflow:highlights": "Mark the best moments of the whole timeline.",
  "workflow:chapters": "Add the markers too.",
  "clip.trim": "Tighten the clips pointed at: take dead air and false starts off their edges, judged from the footage and its sound.",
  "clip.move": "Close the empty gaps on the main track, keeping picture and sound together.",
  "clip.setSpeed": "Find the dull, slow stretches pointed at and speed them up tastefully.",
  "effect.add": "Choose the effect that improves the picture of the clips pointed at most, after looking at it.",
  "effect.setParam": "Correct the light and color of the clips pointed at, after looking at the picture.",
  "effect.setKeyframes": "Add tasteful movement to the clips pointed at.",
  "transition.add": "Put fitting transitions at the cuts of the main track where the scene really changes, not at every cut.",
  "graphic.create": "Make the graphic this video needs most (an opening title if it has none) and place it, built from Premiere's own text.",
  "assets.search": "Find pictures or sounds that fit what the timeline shows, and show them in the chat. Place nothing.",
  "asset.place": "Place the newest library file that is not on the timeline yet, at the playhead.",
  "file.create": "Make a spreadsheet that lists every clip on the timeline with its in point, out point and length.",
  "media.make": "Make a compressed MP4 copy of the clip pointed at.",
  "sound.make": "Make a whoosh and place it at the nearest cut to the playhead.",
  "timeline.export": "Export the whole sequence as an H.264 MP4 with the best fitting preset.",
  "sequence.resize": "Make a copy of the sequence, and make the copy vertical (1080×1920) with the subject in frame.",
  "item.move": "Organise the project: one bin each for video, sound, pictures and sequences, and move the items there.",
  "bin.create": "Organise the project: one bin each for video, sound, pictures and sequences, and move the items there.",
  "clip.rename": "Give the clips pointed at short names that say what they show, after looking at them.",
  "graphic.place": "Place the newest graphic made in this conversation that is not on the timeline yet, at the playhead.",
  "graphic.remove": "Take the graphic pointed at off the timeline.",
  "effect.remove": "Remove the effect added last from the clips pointed at.",
  "transition.remove": "Remove the transitions from the clips pointed at.",
  "track.setMuted": "Mute the track of the selected clip, or turn it back on when it is muted.",
  "track.setLocked": "Lock the track of the selected clip, or unlock it when it is locked.",
  "track.remove": "Remove every empty track.",
  "track.rename": "Give every track a short name that says what is on it.",
  "clips.link": "Link each picture clip with the sound that belongs to it, where they are apart.",
  "sequence.create": "Make a new sequence from the clips pointed at, with the same picture size.",
  "sequence.setInOut": "Set the in and out points around the selected clips; with none selected, around everything.",
  "media.import": "Import the attached and made files that are not in the project yet.",
  "item.rename": "Give project items with camera or download names short names that say what they are.",
  "timeline.edit": "Give the whole timeline a first polish: close gaps, even out the sound, and put right what is clearly wrong.",
  "sequence.read": "Say in a few short lines what is on the timeline and what you would do next.",
  "person.ask": "Ask three or four short questions with person_ask about how this video should turn out, then do it.",
  "history.read": "Say in a few short lines what was changed lately.",
  "clip.effects": "Say which effects the clips pointed at have, and what each is set to.",
  "transcript.fix": "Read the whole transcript and correct the words that were clearly misheard.",
  "chapters.plan": "Write the chapters for the whole timeline.",
  "asset.add": "Find one picture or sound that fits this video best, and add it to the library.",
  "speech.search": "Ask with person_ask which word or name to look for; offer the ones said most as ready answers.",
  "link.open": "Ask for the link with person_ask; the person writes it as their own answer.",
  "template.place": "Place the newest attached .mogrt template at the playhead. If there is none, ask for one.",
  "text.place": "Write the text this video needs most at the playhead (an opening title if it has none), styled to fit the picture.",
  "fonts.list": "Name a few installed fonts that would suit this video, and say what each is good for.",
  "sequence.open": "Ask which sequence to open, with the project's sequences as ready answers.",
  "workflow.open": "Choose the workflow that helps this timeline most, and carry it out.",
  "graphics.templates": "Make the ready graphic that suits this video best, and place it. Rebuild it from Premiere's own text wherever that is possible.",
  "attachment.view": "Look at the newest attachment and use it for the video the way it was most likely meant. If there is none, ask for one.",
  "media.frames": "Say what the picture at the playhead shows and what would improve it.",
  "timeline.look": "Look at the finished picture at a few places and say what would improve it.",
};

/** What Claude is told when a tool with no recipe is pressed. The person wrote nothing. */
export function orderFor(tool: { id: string; title: string; description: string }, language: string): string {
  return [
    "<tool_pressed>",
    `The person pressed the button "${tool.title}" in the Tools view. They typed nothing and expect the finished result.`,
    `What it does: ${tool.description}`,
    ...(HINTS[tool.id] ? [`For this press: ${HINTS[tool.id]}`] : []),
    ...(tool.id.startsWith("workflow:") ? [`Open the workflow "${tool.id.slice(9)}" with workflow_open and follow it.`] : []),
    ...(tool.id.startsWith("graphic.template.") ? [`Use the template "${tool.id.slice(17)}" with graphic_create. It is a finished clip and the person chose it from the list, so give personAgreedToFinishedClip true. Take its words from what the video is about, and place it at the playhead on a free track above the picture.`] : []),
    "Do the job now, from start to finish, on the timeline as it is. What it is about: the selected clips; with none selected, the clip under the playhead for a job on one clip, else the whole timeline.",
    "Choose every setting yourself and well. Do not ask which clip, which style or whether to go on, and do not stop to propose. Only when the job cannot be done at all without something only the person has (a link, a file, a wording), ask for that one thing with person_ask and ready answers.",
    "If there is nothing to do, or it cannot be done here, say why in one sentence.",
    `Write nothing until the job is finished. Then end with one or two short sentences in this language: ${language}. Say what was done, no more.`,
    "</tool_pressed>",
  ].join("\n");
}

