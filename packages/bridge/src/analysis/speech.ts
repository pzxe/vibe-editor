import { childEnv } from "@vibe/renderer";
// Speech to text, on this computer.
//
// The work is done by a small Python program (services/analysis/transcribe.py) that uses
// faster-whisper. The bridge prepares the sound with FFmpeg, starts one worker per job, reads
// its progress, and keeps the finished transcript on disk so the same stretch of the same file
// is never transcribed twice. Nothing is uploaded anywhere.
//
// A job can take longer than a tool call should. `transcribe` therefore waits only so long and
// then answers "working"; the job carries on, and asking again later returns the result.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { z } from "zod";
import type { Logger } from "../logger.ts";
import { MediaError, findOnPath } from "../media/ffmpeg.ts";
import type { Media, Range } from "../media/ffmpeg.ts";

const WordSchema = z.object({ start: z.number(), end: z.number(), word: z.string().max(200) });
const SegmentSchema = z.object({ start: z.number(), end: z.number(), text: z.string().max(5000), words: z.array(WordSchema).max(2000) });
const TranscriptSchema = z.object({
  language: z.string().max(16),
  /** seconds of sound that were listened to */
  durationSeconds: z.number(),
  model: z.string().max(64),
  device: z.string().max(16),
  /** times are seconds from the start of the media file */
  segments: z.array(SegmentSchema).max(100_000),
});
export type Word = z.infer<typeof WordSchema>;
export type Segment = z.infer<typeof SegmentSchema>;
export type Transcript = z.infer<typeof TranscriptSchema>;

export type TranscribeOutcome =
  | { status: "done"; transcript: Transcript }
  /** still running; `fraction` is how far it has got (0 to 1), when known */
  | { status: "working"; fraction: number | null }
  | { status: "failed"; message: string };

export type SpeechQuality = "fast" | "accurate";

export interface Speech {
  /** false until the worker has been found to run on this computer */
  available(): boolean;
  /** resolves once that has been checked */
  ready: Promise<boolean>;
  model: string;
  /** "accurate" uses the large model where it is there; "fast" the usual one. */
  quality: SpeechQuality;
  /** the large model is on this computer */
  accurate(): boolean;
  /** `language` is a code such as "en" or "ar"; leave out to have it detected. */
  transcribe(file: string, range: Range | null, language: string | undefined, waitMs: number): Promise<TranscribeOutcome>;
  /** Where somebody speaks, in seconds of the file: told apart from music and noise, without working out the words. */
  voice(file: string, range: Range | null): Promise<{ status: "done"; stretches: Array<{ start: number; end: number }> } | { status: "failed"; message: string }>;
  /** looks again whether speech recognition can run: call after setting it up or removing it */
  recheck(): Promise<boolean>;
  /** stops any running worker */
  stop(): void;
}

export interface SpeechOptions {
  /** the Python to run; null when none was found */
  python: string | null;
  /** The downloaded speech helper, when it is there. Used before `python`. `model` is a folder. */
  helper?: () => { python: string; model: string } | null;
  /** the large model: a folder or a name, or null when it is not on this computer */
  accurate?: () => string | null;
  /** services/analysis/transcribe.py */
  script: string;
  /** a faster-whisper model name: tiny, base, small, medium, large-v3 ... */
  model: string;
  dataDir: string;
  media: Media;
  log: Logger;
  /** longest stretch one job may cover */
  maxSeconds?: number;
  /** for tests: the program and arguments to start instead of Python */
  command?: (wav: string, language: string, voice?: boolean, model?: string) => { program: string; args: string[] };
}

/** VIBE_PYTHON_PATH first, then `python` on PATH. Whether it can actually transcribe is checked separately. */
export function findPython(env: NodeJS.ProcessEnv = process.env): string | null {
  const configured = env.VIBE_PYTHON_PATH?.trim();
  if (configured) {
    try {
      if (fs.statSync(configured).isFile()) return configured;
    } catch {
      /* fall through to PATH */
    }
  }
  return findOnPath("python", env);
}

interface Job {
  done: Promise<TranscribeOutcome>;
  fraction: number | null;
}

const LANGUAGE = /^[a-z]{2,3}$/;
const CACHE_DAYS = 30;

export function createSpeech(options: SpeechOptions): Speech {
  const { log, media } = options;
  const maxSeconds = options.maxSeconds ?? 3 * 3600;
  const cacheDir = path.join(options.dataDir, "analysis", "transcripts");
  const workDir = path.join(options.dataDir, "analysis", "work");
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.rmSync(workDir, { recursive: true, force: true }); // sound left behind by a run that was cut short
  fs.mkdirSync(workDir, { recursive: true });
  for (const name of fs.readdirSync(cacheDir)) {
    const file = path.join(cacheDir, name);
    if (Date.now() - fs.statSync(file).mtimeMs > CACHE_DAYS * 86_400_000) fs.rmSync(file, { force: true });
  }

  const jobs = new Map<string, Job>();
  const children = new Set<ReturnType<typeof spawn>>();
  let queue: Promise<unknown> = Promise.resolve();
  let usable = false;

  const command = options.command ?? ((wav: string, language: string, voice?: boolean, model?: string) => {
    const helper = options.helper?.();
    return { program: helper?.python ?? options.python!, args: [options.script, "--input", wav, "--model", model ?? helper?.model ?? options.model, "--language", language, ...(voice ? ["--voice"] : [])] };
  });

  /** Reads the worker's JSON lines until it exits. */
  const runWorker = (program: string, args: string[], onEvent: (event: Record<string, unknown>) => void, limitMs = 2 * 60 * 60_000) =>
    new Promise<number | null>((resolve) => {
      const child = spawn(program, args, { windowsHide: true, stdio: ["ignore", "pipe", "ignore"], env: { ...childEnv(), PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1" } });
      children.add(child);
      // A worker that hangs must not hold the queue for ever.
      const timer = setTimeout(() => child.kill(), limitMs);
      timer.unref();
      child.on("close", () => clearTimeout(timer));
      readline.createInterface({ input: child.stdout! }).on("line", (line) => {
        try {
          const event = JSON.parse(line) as unknown;
          if (event && typeof event === "object") onEvent(event as Record<string, unknown>);
        } catch {
          /* a line that is not ours (a library's own print) */
        }
      });
      child.on("error", () => (children.delete(child), resolve(null)));
      child.on("close", (code) => (children.delete(child), resolve(code)));
    });

  const recheck = async (): Promise<boolean> => {
    if (options.command !== undefined) return (usable = true);
    const python = options.helper?.()?.python ?? options.python;
    let ok = false;
    if (python && fs.existsSync(options.script)) {
      await runWorker(python, [options.script, "--check", "--input", "-"], (event) => {
        if (event.event === "ready") ok = true;
      }, 120_000);
      log.info("speech.worker", { available: ok, model: options.model });
    }
    return (usable = ok);
  };
  const ready = recheck();

  async function work(key: string, file: string, range: Range | null, language: string, job: Job, large: string | null): Promise<TranscribeOutcome> {
    const wav = path.join(workDir, `${key}.wav`);
    try {
      const info = await media.probe(file);
      if (!info.hasAudio) return { status: "failed", message: "This file has no sound." };
      const from = range?.from ?? 0;
      const length = Math.max(0, (range ? range.to : info.durationSeconds ?? 0) - from);
      if (length > maxSeconds) return { status: "failed", message: `That is ${Math.round(length / 60)} minutes of sound, more than is transcribed in one go (${Math.round(maxSeconds / 60)} minutes).` };
      await media.audio(file, range, wav);

      const segments: Segment[] = [];
      let done: { language: string; duration: number } | null = null;
      let device = "unknown";
      let failure: string | null = null;
      const { program, args } = command(wav, language, false, large ?? undefined);
      const started = Date.now();
      const code = await runWorker(program, args, (event) => {
        if (event.event === "start") device = String(event.device ?? device);
        else if (event.event === "segment") {
          const parsed = SegmentSchema.safeParse(event);
          // Times arrive relative to the extracted sound; they are kept relative to the file.
          if (parsed.success) segments.push({ start: parsed.data.start + from, end: parsed.data.end + from, text: parsed.data.text, words: parsed.data.words.map((w) => ({ ...w, start: w.start + from, end: w.end + from })) });
        } else if (event.event === "progress" && typeof event.seconds === "number" && length > 0) job.fraction = Math.min(1, event.seconds / length);
        else if (event.event === "done") done = { language: String(event.language ?? ""), duration: Number(event.duration ?? length) };
        else if (event.event === "error") failure = String(event.message ?? "").slice(0, 300);
      });
      const finished = done as { language: string; duration: number } | null;
      if (!finished) {
        log.warn("speech.failed", { code, failure });
        return { status: "failed", message: "Speech recognition stopped before it finished. The bridge log has the reason." };
      }
      const transcript: Transcript = { language: finished.language, durationSeconds: finished.duration, model: large ? "large-v3" : options.model, device, segments };
      fs.writeFileSync(path.join(cacheDir, `${key}.json`), JSON.stringify(transcript));
      log.info("speech.transcribed", { seconds: Math.round(finished.duration), tookMs: Date.now() - started, device, segments: segments.length, language: finished.language });
      return { status: "done", transcript };
    } catch (error) {
      log.warn("speech.failed", { error: error as Error });
      return { status: "failed", message: error instanceof MediaError ? error.message : "The sound could not be prepared for speech recognition." };
    } finally {
      fs.rmSync(wav, { force: true });
    }
  }

  return {
    available: () => usable,
    ready,
    recheck,
    model: options.model,
    quality: "fast",
    accurate: () => usable && (options.accurate?.() ?? null) !== null,

    async transcribe(file, range, language, waitMs) {
      if (!usable) return { status: "failed", message: "Speech recognition is not set up on this computer." };
      const wanted = language && LANGUAGE.test(language) ? language : "auto";
      const large = this.quality === "accurate" ? (options.accurate?.() ?? null) : null;
      let stat: fs.Stats;
      try {
        stat = fs.statSync(file);
      } catch {
        return { status: "failed", message: "The media file was not found on this computer. It may have been moved or be offline." };
      }
      // A changed file (size or date) is a different file as far as the cache is concerned.
      const key = crypto
        .createHash("sha256")
        .update(JSON.stringify([path.resolve(file).toLowerCase(), stat.size, Math.round(stat.mtimeMs), range ? [Math.round(range.from * 100), Math.round(range.to * 100)] : null, large ? "large-v3" : options.model, wanted]))
        .digest("hex")
        .slice(0, 32);

      const cached = path.join(cacheDir, `${key}.json`);
      if (fs.existsSync(cached)) {
        try {
          const transcript = TranscriptSchema.parse(JSON.parse(fs.readFileSync(cached, "utf8")));
          fs.utimesSync(cached, new Date(), new Date()); // still in use: keep it from being cleared out
          return { status: "done", transcript };
        } catch {
          fs.rmSync(cached, { force: true });
        }
      }

      let job = jobs.get(key);
      if (!job) {
        const created: Job = { fraction: null, done: Promise.resolve({ status: "failed", message: "" }) };
        // One worker at a time: two at once would fight over the graphics card.
        created.done = (queue = queue.then(() => work(key, file, range, wanted, created, large))) as Promise<TranscribeOutcome>;
        void created.done.finally(() => jobs.delete(key));
        jobs.set(key, created);
        job = created;
      }
      const running = job;
      return Promise.race([running.done, new Promise<TranscribeOutcome>((resolve) => setTimeout(() => resolve({ status: "working", fraction: running.fraction }), waitMs).unref())]);
    },

    async voice(file, range) {
      if (!usable) return { status: "failed", message: "Speech recognition is not set up on this computer." };
      const listen = async (): Promise<Awaited<ReturnType<Speech["voice"]>>> => {
        const wav = path.join(workDir, `voice-${crypto.randomUUID()}.wav`);
        const from = range?.from ?? 0;
        const stretches: Array<{ start: number; end: number }> = [];
        let finished = false;
        try {
          await media.audio(file, range, wav);
          const { program, args } = command(wav, "auto", true);
          await runWorker(program, args, (event) => {
            if (event.event === "voice" && typeof event.start === "number" && typeof event.end === "number") stretches.push({ start: event.start + from, end: event.end + from });
            else if (event.event === "done") finished = true;
            else if (event.event === "error") log.warn("speech.voice_failed", { failure: String(event.message ?? "").slice(0, 300) });
          }, 20 * 60_000);
        } catch (error) {
          return { status: "failed", message: error instanceof MediaError ? error.message : "The sound could not be prepared for speech recognition." };
        } finally {
          fs.rmSync(wav, { force: true });
        }
        return finished ? { status: "done", stretches } : { status: "failed", message: "Looking for speech stopped before it finished. The bridge log has the reason." };
      };
      const result = queue.then(listen);
      queue = result.catch(() => undefined);
      return result;
    },

    stop() {
      for (const child of children) child.kill();
    },
  };
}
