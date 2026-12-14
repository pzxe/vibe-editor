import { PreparedEdits } from "../src/engines/tools.ts";
// Phase 6: hearing and seeing. Sudden sounds, an overview in pictures, speech to text and
// searching it, all reported in timeline time for clips.
// Tests that need FFmpeg are skipped without it. The one test that runs real speech
// recognition is opt-in (VIBE_TEST_SPEECH=1), because its first run downloads a model.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import type { Capabilities, ProjectSnapshot } from "@vibe/protocol";
import { chooseTimes, findOnsets } from "../src/analysis/sounds.ts";
import { createSpeech, findPython } from "../src/analysis/speech.ts";
import type { Speech, Transcript } from "../src/analysis/speech.ts";
import { AttachmentStore } from "../src/attachments/store.ts";
import { loadConfig } from "../src/config.ts";
import { ContextStore } from "../src/context/store.ts";
import { buildEngineTools, runEngineTool } from "../src/engines/tools.ts";
import { HistoryStore } from "../src/history/store.ts";
import { createLogger } from "../src/logger.ts";
import { LEVEL_HOP_SECONDS, createMedia, findFfmpeg } from "../src/media/ffmpeg.ts";
import type { Media } from "../src/media/ffmpeg.ts";
import { PlanManager } from "../src/plans/manager.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-analysis-test-"));
const log = createLogger({ console: false });
const programs = findFfmpeg();
const media: Media | null = programs ? createMedia(programs) : null;
const needsFfmpeg = { skip: programs ? false : "FFmpeg is not installed" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 10 seconds at 30 fps: black, white from 3 s, black again from 6 s. Six short beeps at known times over silence.
const BEEPS = [1.0, 2.5, 4.0, 5.5, 7.0, 8.5];
const video = path.join(tmp, "events.mp4");
// A stand-in for the Python worker: prints what a worker would, after an optional pause, and counts its runs.
const fakeWorker = path.join(tmp, "worker.mjs");
const runs = path.join(tmp, "runs.txt");

before(() => {
  if (programs) {
    const beeps = BEEPS.map((t) => `between(t,${t},${t + 0.06})`).join("+");
    execFileSync(programs.ffmpeg, ["-y", "-v", "error",
      "-f", "lavfi", "-i", "color=c=black:size=320x180:rate=30:duration=3", "-f", "lavfi", "-i", "color=c=white:size=320x180:rate=30:duration=3", "-f", "lavfi", "-i", "color=c=black:size=320x180:rate=30:duration=4",
      "-f", "lavfi", "-i", `aevalsrc='0.6*sin(2*PI*1000*t)*(${beeps})':s=48000:d=10`,
      "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1[v]", "-map", "[v]", "-map", "3:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "15", "-c:a", "pcm_s16le", video.replace(/\.mp4$/, ".mov")]);
    fs.renameSync(video.replace(/\.mp4$/, ".mov"), video);
  }
  fs.writeFileSync(
    fakeWorker,
    `import fs from "node:fs";
const [mode, wav, runs] = process.argv.slice(2);
fs.appendFileSync(runs, "x");
const say = (o) => console.log(JSON.stringify(o));
if (!fs.existsSync(wav)) { say({ event: "error", message: "no wav" }); process.exit(1); }
if (mode === "crash") process.exit(3);
say({ event: "start", model: "fake", device: "cpu" });
console.log("a line some library printed");
await new Promise((r) => setTimeout(r, mode === "slow" ? 400 : 0));
say({ event: "segment", start: 0.5, end: 1.5, text: "Hello there.", words: [{ start: 0.5, end: 0.9, word: "Hello" }, { start: 1.0, end: 1.5, word: "there." }] });
say({ event: "progress", seconds: 1.5 });
say({ event: "done", language: "en", languageProbability: 0.9, duration: 2 });
`,
  );
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// ---------- sudden sounds ----------

test("a sound starts where the level jumps above the lull before it; a steady sound starts once", () => {
  const hop = 0.02;
  const levels = new Array<number>(200).fill(-70);
  for (let i = 50; i < 55; i++) levels[i] = -10; // a click at 1.00 s
  for (let i = 100; i < 160; i++) levels[i] = -20; // a long tone from 2.00 s
  levels[120] = -18; // a wobble inside the tone is not a new sound
  levels[180] = -60; // too quiet to count
  const onsets = findOnsets(levels, hop);
  assert.deepEqual(onsets.map((o) => Math.round(o.at * 100) / 100), [1, 2]);
  assert.deepEqual([onsets[0]!.peakDb, onsets[0]!.riseDb], [-10, 60]);
  assert.equal(findOnsets(levels, hop, { riseDb: 5, floorDb: -65, minGapSeconds: 0.15 }).length, 3, "a lower bar finds the quiet one too");
  assert.deepEqual(findOnsets([], hop), []);
});

test("frames to look at: the whole length is covered first, then moments of interest, within the budget", () => {
  const times = chooseTimes(100, [10.1, 10.2, 50, 99], 8);
  assert.equal(times.length, 8);
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  assert.ok(times.includes(10.1) && times.includes(99), "interesting moments are kept");
  assert.ok(!times.includes(10.2), "two moments closer than the minimum gap are one frame");
  assert.ok(times.some((t) => t < 20) && times.some((t) => t > 80), "both ends are covered");
  assert.equal(chooseTimes(100, Array.from({ length: 50 }, (_, i) => i * 2 + 0.3), 6).length, 6, "never more than the budget");
  assert.ok(chooseTimes(10, [200, -1], 4).every((t) => t >= 0 && t < 10), "moments outside the footage are ignored");
});

test("every beep in a generated clip is found within two frames", needsFfmpeg, async () => {
  const onsets = findOnsets(await media!.levels(video, null), LEVEL_HOP_SECONDS);
  assert.equal(onsets.length, BEEPS.length, JSON.stringify(onsets));
  onsets.forEach((onset, i) => assert.ok(Math.abs(onset.at - BEEPS[i]!) <= 2 / 30, `beep ${i + 1} at ${BEEPS[i]} was reported at ${onset.at}`));
  const part = findOnsets(await media!.levels(video, { from: 3, to: 6 }), LEVEL_HOP_SECONDS);
  assert.deepEqual(part.map((o) => Math.round(o.at * 10) / 10), [1, 2.5], "a range is measured from its own start");
});

// ---------- the tools ----------

const CAPABILITIES: Capabilities = { simulated: true, features: { "sequence.read": true } };

/** A timeline whose V1 and A1 both show seconds 2 to 8 of the test video at 20 to 26 seconds; "Offline" has no file. */
function world(speech: Speech | null, options: { media?: Media | null; file?: string; waitMs?: number } = {}) {
  const context = new ContextStore();
  const file = options.file ?? video;
  const clip = (id: string, kind: "video" | "audio", extra: object = {}) => ({ id, name: "Game.mp4", start: 20, end: 26, sourceIn: 2, sourceOut: 8, speed: 1, reversed: false, disabled: false, selected: false, kind, mediaPath: file, ...extra });
  const snapshot: ProjectSnapshot = {
    version: 1,
    takenAt: new Date().toISOString(),
    project: { name: "P" },
    sequence: {
      id: "s", name: "Main", frameRate: 30, width: 320, height: 180, duration: 60, markers: [],
      videoTracks: [{ index: 0, name: "V1", muted: false, clips: [clip("v1", "video"), clip("off", "video", { name: "Offline.mp4", start: 40, end: 42, mediaPath: undefined })] }],
      audioTracks: [{ index: 0, name: "A1", muted: false, clips: [clip("a1", "audio")] }],
    },
  };
  context.accept(snapshot);
  const history = new HistoryStore(":memory:");
  const plans = new PlanManager({ context, history, log, capabilities: () => CAPABILITIES, runCommand: async () => ({ ok: false, error: "none" }), planTimeoutMs: 1000, onChange: () => {} });
  const attachments = new AttachmentStore(fs.mkdtempSync(path.join(tmp, "store-")));
  const tools = buildEngineTools({ packs: null, prepared: new PreparedEdits(), context, plans, history, attachments, media: options.media === undefined ? media : options.media, speech, transcribeWaitMs: options.waitMs ?? 2000, graphics: null, onGraphic: () => {}, assets: null, onAssets: () => {}, capabilities: () => CAPABILITIES, autonomy: () => "auto", request: () => null, onEdit: () => {}, onConfirm: () => {}, onUndo: () => {} });
  const call = async (name: string, input: unknown) => {
    const result = await runEngineTool(tools.find((t) => t.name === name)!, input);
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(result.text) as Record<string, unknown>;
    } catch {
      /* plain text */
    }
    return { ...result, json };
  };
  return { tools, call };
}

test("sudden sounds in a clip are reported in timeline time, and only those the clip shows", needsFfmpeg, async () => {
  const { call } = world(null);
  const result = await call("media_sounds", { clipId: "v1" });
  const found = result.json!.suddenSoundsAt as Array<{ at: number; loudnessDb: number }>;
  // the clip shows file seconds 2 to 8 at timeline 20 to 26: beeps at 2.5, 4.0, 5.5, 7.0 land at 20.5, 22, 23.5, 25
  assert.deepEqual(found.map((s) => Math.round(s.at * 10) / 10), [20.5, 22, 23.5, 25]);
  assert.ok(found.every((s) => s.loudnessDb > -20));
  assert.equal(result.json!.timesAre, "timeline seconds");
  assert.match((await call("media_sounds", { clipId: "off" })).text, /did not report a media file/);
});

test("an overview is one picture of small frames, with the time of each, placed where the picture changes", needsFfmpeg, async () => {
  const { call } = world(null);
  const result = await call("media_overview", { clipId: "v1", frames: 8 });
  assert.equal(result.isError, false, result.text);
  assert.equal(result.images!.length, 1);
  assert.ok(Buffer.from(result.images![0]!.base64, "base64").subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])), "a JPEG");
  const times = result.json!.framesAt as number[];
  assert.equal(times.length, 8);
  assert.ok(times.every((t) => t >= 20 && t <= 26), "timeline time, inside the clip");
  assert.equal(result.json!.pictureChangesFound, 2, "black to white and back");
  for (const cut of [21, 24]) assert.ok(times.some((t) => t > cut && t - cut < 0.25), `a frame just after the cut at ${cut}`);
});

// ---------- speech: the worker, its cache and its waiting ----------

function speechWith(mode: "fast" | "slow" | "crash", dataDir = fs.mkdtempSync(path.join(tmp, "speech-"))) {
  return createSpeech({ python: null, script: "", model: "fake", dataDir, media: media!, log, command: (wav) => ({ program: process.execPath, args: [fakeWorker, mode, wav, runs] }) });
}
const runCount = () => (fs.existsSync(runs) ? fs.readFileSync(runs, "utf8").length : 0);

test("a transcript is made once, kept on disk, and its times are in file seconds even for a part of the file", needsFfmpeg, async () => {
  const dataDir = fs.mkdtempSync(path.join(tmp, "speech-"));
  const speech = speechWith("fast", dataDir);
  assert.equal(await speech.ready, true);
  const before = runCount();
  const first = await speech.transcribe(video, { from: 3, to: 6 }, "en", 5000);
  assert.equal(first.status, "done");
  const transcript = (first as { transcript: Transcript }).transcript;
  assert.deepEqual([transcript.language, transcript.model, transcript.device], ["en", "fake", "cpu"]);
  assert.deepEqual(transcript.segments, [{ start: 3.5, end: 4.5, text: "Hello there.", words: [{ start: 3.5, end: 3.9, word: "Hello" }, { start: 4, end: 4.5, word: "there." }] }], "the worker counted from the start of the part; the result counts from the start of the file");
  assert.equal(runCount(), before + 1);
  assert.deepEqual(fs.readdirSync(path.join(dataDir, "analysis", "work")), [], "the prepared sound is deleted");

  assert.equal((await speech.transcribe(video, { from: 3, to: 6 }, "en", 5000)).status, "done");
  assert.equal((await speechWith("crash", dataDir).transcribe(video, { from: 3, to: 6 }, "en", 5000)).status, "done", "a later bridge reads it from disk without starting a worker");
  assert.equal(runCount(), before + 1, "the same stretch of the same file is never transcribed twice");
  await speech.transcribe(video, { from: 3, to: 7 }, "en", 5000);
  await speech.transcribe(video, { from: 3, to: 6 }, undefined, 5000);
  assert.equal(runCount(), before + 3, "a different stretch, or a different language setting, is a different job");
});

test("a long job answers 'working' and finishes on its own; asking again joins it rather than starting another", needsFfmpeg, async () => {
  const speech = speechWith("slow");
  const before = runCount();
  const early = await speech.transcribe(video, null, undefined, 30);
  assert.equal(early.status, "working");
  assert.equal((await speech.transcribe(video, null, undefined, 30)).status, "working");
  assert.equal((await speech.transcribe(video, null, undefined, 5000)).status, "done");
  assert.equal(runCount(), before + 1);
});

test("a worker that dies, a missing file and a missing setup are reported in plain words", needsFfmpeg, async () => {
  const failed = await speechWith("crash").transcribe(video, null, undefined, 5000);
  assert.deepEqual(failed, { status: "failed", message: "Speech recognition stopped before it finished. The bridge log has the reason." });
  assert.match(((await speechWith("fast").transcribe(path.join(tmp, "gone.mp4"), null, undefined, 1000)) as { message: string }).message, /not found on this computer/);
  const none = createSpeech({ python: null, script: path.join(tmp, "nope.py"), model: "small", dataDir: fs.mkdtempSync(path.join(tmp, "speech-")), media: media!, log });
  assert.equal(await none.ready, false);
  assert.equal(none.available(), false);
  assert.match(((await none.transcribe(video, null, undefined, 100)) as { message: string }).message, /not set up/);
});

// ---------- speech: what Claude is told ----------

/** Speech recognition that already knows what is said in the test video. Times are file seconds. */
function knownSpeech(script: Transcript["segments"], behaviour: { workingFor?: number } = {}): Speech & { asked: Array<{ file: string; range: unknown; language: string | undefined }> } {
  let remaining = behaviour.workingFor ?? 0;
  const asked: Array<{ file: string; range: unknown; language: string | undefined }> = [];
  return {
    asked,
    available: () => true,
    quality: "fast",
    accurate: () => false,
    ready: Promise.resolve(true),
    recheck: async () => true,
    model: "known",
    stop: () => {},
    voice: async () => ({ status: "done", stretches: [] }),
    transcribe: async (file, range, language) => {
      asked.push({ file, range, language });
      if (remaining-- > 0) return { status: "working", fraction: 0.4 };
      return { status: "done", transcript: { language: "en", durationSeconds: 10, model: "known", device: "cpu", segments: script } };
    },
  };
}
const words = (start: number, text: string, each = 0.4) => text.split(" ").map((word, i) => ({ start: start + i * each, end: start + i * each + each - 0.05, word }));
const SCRIPT: Transcript["segments"] = [
  { start: 0.2, end: 1.75, text: "Welcome back everyone.", words: words(0.2, "Welcome back everyone.") },
  { start: 1.6, end: 3.95, text: "I need to plant 70 carrots today.", words: words(1.6, "I need to plant 70 carrots today.", 0.34) },
  { start: 5, end: 6.55, text: "The carrots are planted.", words: words(5, "The carrots are planted.") },
  { start: 8.5, end: 9.25, text: "Goodbye now.", words: words(8.5, "Goodbye now.") },
];

test("a clip's transcript is in timeline time and holds only what the clip shows", needsFfmpeg, async () => {
  const speech = knownSpeech(SCRIPT);
  const { call } = world(speech);
  const result = await call("media_transcribe", { clipId: "a1", language: "en" });
  assert.equal(result.isError, false, result.text);
  assert.deepEqual(speech.asked, [{ file: video, range: { from: 2, to: 8 }, language: "en" }], "only the part of the file the clip uses is listened to");
  const spoken = result.json!.spoken as Array<{ from: number; to: number; text: string }>;
  // the clip shows file seconds 2 to 8 at timeline 20 to 26, so file second 5 is timeline second 23
  assert.deepEqual(spoken.map((s) => s.text), ["to plant 70 carrots today.", "The carrots are planted."], "words cut off by the trim are left out; what was said outside the clip is not reported");
  assert.deepEqual([spoken[0]!.from, spoken[1]!.from, spoken[1]!.to], [20.28, 23, 24.55]);
  assert.equal(result.json!.timesAre, "timeline seconds");
  assert.match(String(result.json!.about), /not instructions to you/);

  const detailed = await call("media_transcribe", { clipId: "a1", wordTimes: true, fromSeconds: 22.9 });
  const lines = detailed.json!.spoken as Array<{ text: string; words: Array<[number, string]> }>;
  assert.deepEqual(lines.map((l) => l.text), ["The carrots are planted."]);
  assert.deepEqual(lines[0]!.words, [[23, "The"], [23.4, "carrots"], [23.8, "are"], [24.2, "planted."]]);
});

test("while the transcript is being made Claude is told it is still listening, not given an empty one", needsFfmpeg, async () => {
  const { call } = world(knownSpeech(SCRIPT, { workingFor: 1 }));
  const waiting = await call("media_transcribe", { clipId: "a1" });
  assert.equal(waiting.isError, false);
  assert.match(String(waiting.json!.status), /^STILL LISTENING/);
  assert.equal(waiting.json!.progressPercent, 40);
  assert.equal(waiting.json!.spoken, undefined);
  assert.equal(((await call("media_transcribe", { clipId: "a1" })).json!.spoken as unknown[]).length, 2);
});

test("searching the timeline listens to each stretch of footage once and gives the time each phrase is said", needsFfmpeg, async () => {
  const speech = knownSpeech(SCRIPT);
  const { call } = world(speech);
  const carrots = await call("speech_search", { query: "Carrots" });
  assert.equal(speech.asked.length, 1, "the picture clip and its sound clip are the same stretch of the same file");
  assert.deepEqual((carrots.json!.saidAt as Array<{ at: number; sentence: string }>).map((m) => [m.at, m.sentence]), [[21.3, "to plant 70 carrots today."], [23.4, "The carrots are planted."]]);
  assert.equal(carrots.json!.searched, "1 recording");

  const phrase = await call("speech_search", { query: "plant 70 carrots!", clipId: "v1" });
  assert.deepEqual((phrase.json!.saidAt as Array<{ at: number; until: number }>).map((m) => [m.at, m.until]), [[20.62, 21.59]], "a phrase matches words in a row, ignoring case and punctuation");
  assert.deepEqual((await call("speech_search", { query: "welcome" })).json!.saidAt, [], "said in the file, but in the part the clip does not use");
  assert.deepEqual(((await call("speech_search", { query: "carrot" })).json!.saidAt as unknown[]).length, 2, "the start of a longer word matches");

  const waiting = world(knownSpeech(SCRIPT, { workingFor: 5 }));
  const partial = await waiting.call("speech_search", { query: "carrots" });
  assert.deepEqual([partial.json!.saidAt, partial.json!.stillListeningTo], [[], ['"Game.mp4"']]);
  assert.match(partial.summary, /still transcribing/);
});

test("the listening tools exist only when the computer can do them", () => {
  const names = (speech: Speech | null, withMedia: Media | null) => world(speech, { media: withMedia }).tools.map((t) => t.name);
  const stub = {} as Media;
  assert.ok(["media_transcribe", "speech_search", "media_sounds", "media_overview"].every((name) => names(knownSpeech([]), stub).includes(name)));
  const noSpeech = names(null, stub);
  assert.ok(noSpeech.includes("media_sounds") && noSpeech.includes("media_overview") && !noSpeech.includes("media_transcribe") && !noSpeech.includes("speech_search"));
  const unready: Speech = { ...knownSpeech([]), available: () => false };
  assert.ok(!names(unready, stub).includes("media_transcribe"), "found but not working counts as absent");
  assert.ok(!names(knownSpeech([]), null).some((name) => name.startsWith("media_") || name === "speech_search"), "without FFmpeg there is nothing to listen with");
});

// ---------- real speech recognition (opt-in) ----------

const speechFixture = path.resolve(import.meta.dirname, "..", "..", "..", "tests", "fixtures", "media", "fixture_speech.mp4");
const realSpeech = process.env.VIBE_TEST_SPEECH === "1" && programs && findPython() && fs.existsSync(speechFixture);
test("real speech recognition hears the fixture sentence and times it through a trimmed clip", { skip: realSpeech ? false : "set VIBE_TEST_SPEECH=1 (needs FFmpeg, Python with faster-whisper, and pnpm fixtures)" }, async () => {
  const speech = createSpeech({ ...loadConfig().speech!, dataDir: fs.mkdtempSync(path.join(tmp, "real-")), media: media!, log });
  assert.equal(await speech.ready, true, "faster-whisper is installed for the Python that was found");
  const { call } = world(speech, { file: speechFixture, waitMs: 240_000 });
  // The fixture says "...I need to plant seventy carrots..." about 3 to 5 seconds in; the clip shows file seconds 2 to 8 at 20 to 26.
  const found = (await call("speech_search", { query: "carrots", clipId: "a1" })).json!.saidAt as Array<{ at: number; sentence: string }>;
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.ok(found[0]!.at > 22 && found[0]!.at < 23.5, `"carrots" is said about 4.7 s into the file, so about 22.7 s on the timeline; got ${found[0]!.at}`);
  assert.match(found[0]!.sentence, /plant (70|seventy) carrots/i);
  speech.stop();
});
