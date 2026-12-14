// Phase 16: correcting a transcript, subtitle files, chapters, cutting by speech and by choice,
// and cleaning up sound. Speech recognition is a stand-in here; the sound is real (FFmpeg).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { simulate } from "@vibe/protocol";
import type { Capabilities, Operation, ProjectSnapshot } from "@vibe/protocol";
import { applyCorrections, createTranscripts, joinWords, splitWords } from "../src/analysis/corrections.ts";
import { createSpeech } from "../src/analysis/speech.ts";
import type { Speech, Transcript } from "../src/analysis/speech.ts";
import { Exports, chapterList, subtitles } from "../src/analysis/subtitles.ts";
import { createAssets } from "../src/assets/library.ts";
import { AttachmentStore } from "../src/attachments/store.ts";
import { ContextStore } from "../src/context/store.ts";
import { PreparedEdits, buildEngineTools, runEngineTool } from "../src/engines/tools.ts";
import type { EngineToolDeps } from "../src/engines/tools.ts";
import { HistoryStore } from "../src/history/store.ts";
import { createLogger } from "../src/logger.ts";
import { createMedia, findFfmpeg } from "../src/media/ffmpeg.ts";
import { captionLines, planPauseCut } from "../src/packs/planners.ts";
import { createPacks } from "../src/packs/store.ts";
import { PlanManager } from "../src/plans/manager.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-speech-tools-"));
const log = createLogger({ console: false });
const programs = findFfmpeg();
const media = programs ? createMedia(programs) : null;
const needsFfmpeg = { skip: programs ? false : "FFmpeg is not installed" };
const recording = path.join(tmp, "talk.wav");

before(() => {
  // Ten seconds: a hiss throughout, and a loud tone (standing in for a voice) at 1-3 s and 6-8 s.
  if (programs) execFileSync(programs.ffmpeg, ["-y", "-v", "error", "-f", "lavfi", "-i", "anoisesrc=r=48000:a=0.02:d=10:seed=7", "-f", "lavfi", "-i", "aevalsrc='0.4*sin(2*PI*300*t)*(between(t,1,3)+between(t,6,8))':s=48000:d=10", "-filter_complex", "amix=inputs=2:normalize=0", "-c:a", "pcm_s16le", recording]);
  else fs.writeFileSync(recording, "no sound");
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const words = (start: number, text: string, each = 0.4) => text.split(" ").map((word, i) => ({ start: start + i * each, end: start + i * each + 0.3, word }));
const segment = (start: number, text: string) => {
  const list = words(start, text);
  return { start, end: list.at(-1)!.end, text, words: list };
};
const heard = (): Transcript => ({ language: "en", durationSeconds: 10, model: "test", device: "cpu", segments: [segment(1, "I live in leon ida now."), segment(6, "um Welcome to Leonida.")] });

// ---------- correcting ----------

test("a correction changes only its own words, and the others keep their times", () => {
  const fixed = applyCorrections(heard(), [{ from: 2.2, to: 2.9, text: "Leonida" }]);
  assert.equal(fixed.segments[0]!.text, "I live in Leonida now.");
  assert.deepEqual(fixed.segments[0]!.words.map((w) => [w.word, Math.round(w.start * 10) / 10]), [["I", 1], ["live", 1.4], ["in", 1.8], ["Leonida", 2.2], ["now.", 3]]);
  assert.deepEqual(fixed.segments[1], heard().segments[1], "other lines are untouched");
  assert.equal(applyCorrections(heard(), [{ from: 6, to: 6.3, text: "" }]).segments[1]!.text, "Welcome to Leonida.");
  assert.equal(applyCorrections(heard(), [{ from: 6, to: 7.5, text: "" }]).segments.length, 1, "a line with nothing left is gone");
});

test("languages without spaces are split into words and joined again without any", () => {
  assert.deepEqual(splitWords("Hello there."), ["Hello", "there."]);
  const chinese = "今天天气很好。";
  assert.ok(splitWords(chinese).length > 2);
  assert.equal(joinWords(splitWords(chinese)), chinese);
  assert.equal(joinWords(["مرحبا", "بكم"]), "مرحبا بكم");
  const [line, next] = captionLines([{ from: 0, to: 4, text: "今天天气很好我们一起去公园散步吧", words: [] }], { maxChars: 20 });
  assert.ok(line && next, "a long line of Chinese is broken although it has no spaces");
  assert.ok([...line.text].length <= 10 && !line.text.includes(" "));
});

test("corrections are kept per file, survive a restart, and can be taken back", () => {
  const dataDir = fs.mkdtempSync(path.join(tmp, "data-"));
  const file = path.join(dataDir, "a.wav");
  fs.writeFileSync(file, "one");
  const first = createTranscripts(dataDir);
  const ref = first.open({ file, label: "a", timesAre: "timeline seconds", transcript: heard(), report: (t) => (t < 5 ? null : t + 100) });
  const lines = first.read(ref)!.lines;
  assert.deepEqual(lines.map((l) => [l.text, l.at]), [["um Welcome to Leonida.", 106]], "only what the clip shows, in its times");
  assert.equal(first.save(ref, [{ from: 1, to: 2, text: "no such line" }]), false);
  assert.equal(first.save(ref, [{ from: lines[0]!.from, to: lines[0]!.to, text: "Welcome  to\nVice City." }]), true);

  const again = createTranscripts(dataDir);
  assert.equal(again.corrected(file, heard()).segments[1]!.text, "Welcome to Vice City.");
  assert.equal(again.corrected(file, heard()).segments[0]!.text, heard().segments[0]!.text);
  assert.equal(first.read(ref)!.corrected, true);
  // a line that was corrected can be corrected again
  const now = first.read(ref)!.lines[0]!;
  assert.equal(first.save(ref, [{ from: now.from, to: now.to, text: "Welcome to Leonida." }]), true);
  assert.equal(first.read(ref)!.lines[0]!.text, "Welcome to Leonida.");
  assert.equal(first.reset(ref), true);
  assert.equal(again.corrected(file, heard()).segments[1]!.text, "um Welcome to Leonida.");

  first.correct(file, [{ from: 6, to: 6.3, text: "" }]);
  fs.writeFileSync(file, "another recording");
  assert.equal(again.corrected(file, heard()).segments[1]!.text, "um Welcome to Leonida.", "a changed file starts afresh");
  assert.equal(first.read("tr-unknown00"), null);
});

// ---------- files ----------

test("subtitle files have the exact form players expect", () => {
  const lines = [{ text: "Hello <b> & you", from: 0, to: 1.5 }, { text: "two --> lines\n\nhere", from: 3661.0004, to: 3663.25 }];
  assert.equal(subtitles(lines, "srt"), "1\r\n00:00:00,000 --> 00:00:01,500\r\nHello <b> & you\r\n\r\n2\r\n01:01:01,000 --> 01:01:03,250\r\ntwo → lines here\r\n");
  assert.equal(subtitles(lines, "vtt"), "WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nHello &lt;b&gt; &amp; you\n\n01:01:01.000 --> 01:01:03.250\ntwo → lines here\n");
  assert.equal(subtitles(lines, "txt"), "Hello <b> & you\r\ntwo → lines here\r\n");
  assert.match(subtitles([{ text: "x", from: 59.9996, to: 61 }], "srt"), /00:01:00,000 -->/, "rounding carries over");
});

test("an exported file never replaces another, and only files in the folder can be shown", () => {
  const out = new Exports(fs.mkdtempSync(path.join(tmp, "out-")));
  assert.equal(out.write('My: "talk"/..\\x', "srt", "a"), "My talk x.srt");
  assert.equal(out.write('My: "talk"/..\\x', "srt", "a"), "My talk x.srt", "the same text is not written twice");
  assert.equal(out.write('My: "talk"/..\\x', "srt", "b"), "My talk x 2.srt");
  assert.equal(out.write("فيديو ليونيدا", "vtt", "c"), "فيديو ليونيدا.vtt");
  assert.equal(fs.readFileSync(out.file("My talk x.srt")!, "utf8"), "a");
  for (const name of ["../a.txt", "..", "", "C:\\Windows\\win.ini", "nothing.srt"]) assert.equal(out.file(name), null, name);
});

test("chapters follow YouTube's rules or the reason is given", () => {
  const at = (...times: number[]) => times.map((t, i) => ({ at: t, title: `Part ${i + 1}` }));
  assert.deepEqual(chapterList(at(0, 65.8, 300), 600), { text: "0:00 Part 1\n1:05 Part 2\n5:00 Part 3" });
  assert.deepEqual(chapterList(at(0, 65, 3700), 4000), { text: "0:00:00 Part 1\n0:01:05 Part 2\n1:01:40 Part 3" });
  const problems = (list: ReturnType<typeof at>, seconds: number) => (chapterList(list, seconds) as { problems: string[] }).problems.join(" ");
  assert.match(problems(at(0, 20), 60), /at least three/);
  assert.match(problems(at(5, 20, 40), 60), /start at 0:00/);
  assert.match(problems(at(0, 5, 40), 60), /"Part 1" would last 5 seconds/);
  assert.match(problems(at(0, 20, 55), 60), /"Part 3" would last 5 seconds/);
  assert.match(problems(at(0, 20, 80), 60), /after the end/);
});

// ---------- the tools ----------

const CAPABILITIES: Capabilities = { simulated: true, features: { "sequence.read": true, "plan.execute": true, "clip.remove": true, "clip.split": true, "clip.move": true, markers: true, "graphic.place": true, "asset.place": true, "clip.disable": true } };

/** V1 and A1 show the whole recording at 20 to 30 s; A2 is empty. */
function world(transcript: Transcript | null = heard(), voice: Array<{ start: number; end: number }> = []) {
  const dataDir = fs.mkdtempSync(path.join(tmp, "world-"));
  const context = new ContextStore();
  const clip = (id: string, kind: "video" | "audio") => ({ id, name: "talk.wav", start: 20, end: 30, sourceIn: 0, sourceOut: 10, speed: 1, reversed: false, disabled: false, selected: false, kind, mediaPath: recording, effects: [] });
  const snapshot: ProjectSnapshot = {
    version: 1, takenAt: new Date().toISOString(), project: { name: "P" },
    sequence: { id: "s", name: "Main", frameRate: 25, width: 1920, height: 1080, duration: 60, markers: [], videoTracks: [{ index: 0, name: "V1", muted: false, clips: [clip("v1", "video")] }], audioTracks: [{ index: 0, name: "A1", muted: false, clips: [clip("a1", "audio")] }, { index: 1, name: "A2", muted: false, clips: [] }] },
  };
  context.accept(snapshot);
  const speech: Speech | null = transcript && {
    available: () => true, quality: "fast", accurate: () => false, ready: Promise.resolve(true), recheck: async () => true, model: "test", stop: () => {},
    voice: async () => ({ status: "done", stretches: voice }),
    transcribe: async () => ({ status: "done", transcript }),
  };
  const history = new HistoryStore(":memory:");
  const prepared = new PreparedEdits();
  const files: string[] = [];
  const cards: Array<{ ref: string; title: string }> = [];
  const deps: EngineToolDeps = {
    packs: createPacks({ builtInDir: path.resolve(import.meta.dirname, "../../../tool-packs"), userDir: path.join(dataDir, "packs"), stateFile: path.join(dataDir, "packs.json"), log }), prepared, context, history, media, speech, graphics: null, transcribeWaitMs: 1000,
    plans: new PlanManager({ context, history, log, capabilities: () => CAPABILITIES, runCommand: async () => ({ ok: false, error: "none" }), planTimeoutMs: 1000, onChange: () => {} }),
    attachments: new AttachmentStore(path.join(dataDir, "attachments")),
    assets: createAssets({ dataDir, media, log, webSearch: false }),
    transcripts: createTranscripts(dataDir), exports: new Exports(dataDir),
    onFile: (name) => void files.push(name), onTranscript: (card) => void cards.push(card),
    onGraphic: () => {}, onAssets: () => {}, capabilities: () => CAPABILITIES, autonomy: () => "auto", request: () => null, onEdit: () => {}, onConfirm: () => {}, onUndo: () => {},
  };
  const call = async (name: string, input: unknown) => {
    const result = await runEngineTool(buildEngineTools(deps).find((t) => t.name === name)!, input);
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(result.text) as Record<string, unknown>;
    } catch {
      /* plain text */
    }
    return { ...result, json };
  };
  return { call, deps, prepared, files, cards, snapshot };
}

test("a corrected name shows up in the transcript, the search and the subtitle file", needsFfmpeg, async () => {
  const { call, deps, files, cards } = world();
  const fixed = await call("transcript_fix", { clipId: "a1", corrections: [{ heard: "leon ida", correct: "Leonida" }, { heard: "nobody said this", correct: "x" }] });
  assert.equal(fixed.isError, false, fixed.text);
  assert.deepEqual(fixed.json.notFound, ["nobody said this"]);
  assert.equal(((await call("speech_search", { query: "Leonida", clipId: "a1" })).json.saidAt as unknown[]).length, 2);

  const written = await call("captions_export", {});
  assert.equal(written.isError, false, written.text);
  assert.deepEqual(files, ["Main.srt"]);
  assert.match(fs.readFileSync(deps.exports!.file("Main.srt")!, "utf8"), /^1\r\n00:00:21,000 --> 00:00:2\d,\d{3}\r\nI live in Leonida now\.\r\n/, "in the sequence's times");

  // punctuation stays, and one place can be picked by its time
  await call("transcript_fix", { clipId: "a1", corrections: [{ heard: "leonida", correct: "Vice City", atSeconds: 27 }] });
  const spoken = (await call("media_transcribe", { clipId: "a1" })).json.spoken as Array<{ text: string }>;
  assert.deepEqual(spoken.map((s) => s.text), ["I live in Leonida now.", "um Welcome to Vice City."]);
  assert.match((await call("transcript_fix", { clipId: "a1", corrections: [{ heard: "banana", correct: "x" }] })).text, /Nothing was corrected/);

  const opened = await call("transcript_open", { clipId: "a1" });
  assert.equal(opened.json.lines, 2);
  assert.deepEqual(deps.transcripts!.read(cards[0]!.ref)!.lines.map((l) => [l.at, l.text]), [[21, "I live in Leonida now."], [26, "um Welcome to Vice City."]]);
});

test("chosen words are cut exactly, in two passes, with the same cutsId", needsFfmpeg, async () => {
  const { call, prepared, deps, snapshot } = world();
  const first = await call("cleanup_plan", { clipId: "a1", pauses: false, cut: [{ from: 26, to: 26.4 }] });
  assert.equal(first.isError, false, first.text);
  assert.equal(first.json.stage, "cut");
  const cutsId = String(first.json.cutsId);
  let n = 0;
  const run = (operations: Operation[]) => {
    const sequence = operations.reduce((s, op) => simulate(s, op), deps.context.snapshot!.sequence!);
    for (const track of [...sequence.videoTracks, ...sequence.audioTracks]) track.clips = track.clips.map((c) => (c.id.includes("#") ? { ...c, id: `n${++n}` } : c));
    deps.context.accept({ ...snapshot, version: deps.context.snapshot!.version + 1, sequence });
  };
  run(prepared.get(String(first.json.preparedEdit))!.operations);
  const second = await call("cleanup_plan", { clipId: "a1", pauses: false, cutsId });
  assert.equal(second.json.stage, "remove", second.text);
  run(prepared.get(String(second.json.preparedEdit))!.operations);
  assert.deepEqual(deps.context.snapshot!.sequence!.audioTracks[0]!.clips.map((c) => [c.start, Math.round(c.end * 100) / 100, Math.round(c.sourceIn * 100) / 100]), [[20, 26, 0], [26, 29.6, 6.4]]);
  assert.equal((await call("cleanup_plan", { clipId: "a1", pauses: false, cutsId })).json.stage, "nothing");
  assert.match((await call("cleanup_plan", { clipId: "a1", cutsId: "cuts-00000000" })).text, /not known/);
  assert.match((await call("cleanup_plan", { clipId: "a1", pauses: false })).text, /say what to cut/);
});

test("pauses are found between speech even when the recording is never quiet", needsFfmpeg, async () => {
  const { call } = world(heard(), [{ start: 1, end: 3 }, { start: 6, end: 8 }]);
  assert.equal((await call("cleanup_plan", { clipId: "a1", quieterThanDb: -60 })).json.stage, "nothing", "by loudness the hiss hides the pauses");
  const found = await call("cleanup_plan", { clipId: "a1", detect: "speech" });
  assert.equal(found.json.stage, "cut", found.text);
  assert.match((await world(heard(), []).call("cleanup_plan", { clipId: "a1", detect: "speech" })).text, /Nobody was heard/);
  assert.match((await world(null).call("cleanup_plan", { clipId: "a1", detect: "speech" })).text, /[Ss]peech recognition/);
});

test("a chosen stretch beside a pause makes one cut with it", () => {
  const sequence = world().snapshot.sequence!;
  const plan = planPauseCut({ sequence, mediaPath: recording, silences: [{ start: 3, end: 5 }], chosen: [{ start: 5, end: 5.5 }], keepSeconds: 0.04, closeGaps: true });
  assert.ok(plan.stage === "cut" && plan.pauses === 1 && plan.operations.length === 4, JSON.stringify(plan));
});

test("chapters come back as text to paste and as markers", async () => {
  const { call, prepared } = world();
  const made = await call("chapters_plan", { chapters: [{ atSeconds: 0, title: "Start" }, { atSeconds: 20.7, title: "The map" }, { atSeconds: 40, title: "End" }] });
  assert.equal(made.json.forTheDescription, "0:00 Start\n0:20 The map\n0:40 End");
  assert.deepEqual(prepared.get(String(made.json.preparedEdit))!.operations.map((op) => op.type === "marker.add" && [op.start, op.name]), [[0, "Start"], [20, "The map"], [40, "End"]]);
  const refused = await call("chapters_plan", { chapters: [{ atSeconds: 0, title: "Start" }] });
  assert.ok(refused.isError && /at least three/.test(refused.text));
});

test("a cleaned copy has less noise, the same length, and goes beside the original", needsFfmpeg, async () => {
  const { call, deps, prepared } = world();
  const made = await call("audio_clean", { clipId: "v1" });
  assert.equal(made.isError, false, made.text);
  const file = deps.assets!.file(String(made.json.assetId))!;
  assert.ok(Math.abs((await media!.probe(file)).durationSeconds! - 10) < 0.05, "same length, so it stays in step with the picture");
  // Loudness apart, how far the noise lies under the voice is what matters.
  const gap = async (of: string) => {
    const levels = [...(await media!.levels(of, null))];
    const mean = (from: number, to: number) => levels.slice(from * 50, to * 50).reduce((a, b) => a + b, 0) / ((to - from) * 50);
    return mean(6.5, 7.5) - mean(4, 5.5);
  };
  const [before, after] = [await gap(recording), await gap(file)];
  assert.ok(after > before + 5, `the noise lies ${before.toFixed(1)} dB under the voice before and ${after.toFixed(1)} dB after`);
  assert.equal(made.json.wouldGoOn, "A2");
  const operations = prepared.get(String(made.json.preparedEdit))!.operations;
  assert.deepEqual(operations.map((op) => op.type), ["asset.place", "clip.setDisabled"], "nothing is removed");
  assert.ok(operations[1]!.type === "clip.setDisabled" && operations[1]!.clipId === "a1");

  // On the timeline it counts as the recording it came from: heard once, and cut along with the picture.
  const placed = operations.reduce((s, op) => simulate(s, op.type === "asset.place" ? { ...op, file, name: "cleaned", mediaKind: "audio" } : op), deps.context.snapshot!.sequence!);
  deps.context.accept({ ...deps.context.snapshot!, version: 2, sequence: placed });
  assert.equal((await call("speech_search", { query: "welcome" })).json.searched, "1 recording");
  const cut = await call("cleanup_plan", { clipId: "v1", pauses: false, cut: [{ from: 26, to: 26.4 }] });
  const ids = prepared.get(String(cut.json.preparedEdit))!.operations.map((op) => op.type === "clip.split" && op.clipId);
  assert.ok(ids.includes(placed.audioTracks[1]!.clips[0]!.id) && ids.includes("v1") && ids.includes("a1"), JSON.stringify(ids));

  deps.context.snapshot!.sequence!.audioTracks.pop();
  assert.match((await call("audio_clean", { clipId: "a1" })).text, /no audio track that is empty/);
});

test("the speech detector's answer is read in file seconds", needsFfmpeg, async () => {
  const worker = path.join(tmp, "voice.mjs");
  fs.writeFileSync(worker, `console.log(JSON.stringify({ event: "voice", start: 0.5, end: 1.5 })); if (process.argv[2] !== "cut") console.log(JSON.stringify({ event: "done", duration: 4 }));`);
  const speechWith = (mode: string) => createSpeech({ python: null, script: "", model: "fake", dataDir: fs.mkdtempSync(path.join(tmp, "voice-")), media: media!, log, command: () => ({ program: process.execPath, args: [worker, mode] }) });
  const speech = speechWith("whole");
  await speech.ready;
  assert.deepEqual(await speech.voice(recording, { from: 2, to: 6 }), { status: "done", stretches: [{ start: 2.5, end: 3.5 }] });
  const broken = speechWith("cut");
  await broken.ready;
  assert.equal((await broken.voice(recording, null)).status, "failed", "half an answer is not an answer");
});
