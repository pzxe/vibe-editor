import { childEnv } from "@vibe/renderer";
// Looking at and listening to media files, through the FFmpeg installed on the computer.
//
// Nothing here is given a path by the model. Callers pass either a file the attachment store
// created or a media path Premiere itself reported for a clip in the open sequence.
// FFmpeg is started directly (no shell), may only open local files, and has a time limit.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { makeCommand } from "./make.ts";
import type { MakeSpec } from "./make.ts";

export interface MediaInfo {
  durationSeconds: number | null;
  video: { width: number; height: number; frameRate: number | null } | null;
  hasAudio: boolean;
}

export interface Range {
  /** seconds from the start of the file; null when the whole file is meant */
  from: number;
  to: number;
}

export interface Media {
  /** Describes the file, or throws MediaError. */
  probe(file: string): Promise<MediaInfo>;
  /** One JPEG per requested time. A time past the end yields no frame. */
  frames(file: string, atSeconds: number[], maxWidth?: number): Promise<Array<{ atSeconds: number; jpeg: Buffer }>>;
  /** Times (seconds in the file) where the picture changes abruptly. */
  scenes(file: string, threshold: number, range: Range | null): Promise<number[]>;
  /** Stretches (seconds in the file) quieter than `noiseDb` for at least `minSeconds`. */
  silence(file: string, noiseDb: number, minSeconds: number, range: Range | null): Promise<Array<{ start: number; end: number }>>;
  /** Writes the sound as 16 kHz mono WAV, the form speech recognition wants. */
  audio(file: string, range: Range | null, outFile: string): Promise<void>;
  /** Writes the sound again as a 48 kHz WAV with steady background noise and rumble turned down, at a normal speaking level. */
  cleanSound(file: string, range: Range | null, strength: CleanStrength, outFile: string): Promise<void>;
  /** Loudness in dB (0 = full scale) for every LEVEL_HOP_SECONDS of sound, from the start of the range. */
  levels(file: string, range: Range | null): Promise<Float32Array>;
  /** Small frames at the given times, laid out left to right, top to bottom in one picture. `shown` lists the times that produced a frame, in that order. */
  sheet(file: string, atSeconds: number[], columns: number, cellWidth?: number): Promise<{ jpeg: Buffer; shown: number[] } | null>;
  /** Makes a new file from an existing one (see make.ts). Throws MakeProblem or MediaError. */
  make(spec: MakeSpec, file: string, outFile: string, extra?: { look?: string; sound?: string }): Promise<void>;
  /** A picture of the sound (time across, pitch up) and how loud it is. */
  hear(file: string, range: Range): Promise<{ picture: Buffer; lufs: number | null; peakDb: number | null }>;
}

/** How far steady noise is turned down, in dB. More than this starts to eat into the voice. */
export const CLEAN_STRENGTH = { light: 8, medium: 14, strong: 24 } as const;
export type CleanStrength = keyof typeof CLEAN_STRENGTH;

/** Spacing of the loudness measurements `levels` returns. */
export const LEVEL_HOP_SECONDS = 0.02;
const LEVEL_RATE = 8000;
/** Longest stretch of sound `levels` will measure. */
const MAX_LEVEL_SECONDS = 4 * 3600;

/** A problem worth telling the person about, in plain words. */
export class MediaError extends Error {}

const LOCAL_ONLY = ["-protocol_whitelist", "file"];
const MAX_RESULTS = 300;

export function findOnPath(name: string, env: NodeJS.ProcessEnv): string | null {
  for (const dir of (env.PATH ?? env.Path ?? "").split(path.delimiter)) {
    if (!dir) continue;
    for (const candidate of process.platform === "win32" ? [`${name}.exe`] : [name]) {
      const full = path.join(dir, candidate);
      try {
        if (fs.statSync(full).isFile()) return full;
      } catch {
        /* not here */
      }
    }
  }
  return null;
}

/** Finds FFmpeg: VIBE_FFMPEG_PATH (the program or its folder), then the copy that comes with an installed Vibe Editor, then PATH. Null when there is none. */
export function findFfmpeg(env: NodeJS.ProcessEnv = process.env): { ffmpeg: string; ffprobe: string } | null {
  const bundled = env.VIBE_RESOURCES?.trim();
  for (const configured of [env.VIBE_FFMPEG_PATH?.trim(), bundled && path.join(bundled, "ffmpeg")]) {
    if (!configured) continue;
    try {
      const dir = fs.statSync(configured).isDirectory() ? configured : path.dirname(configured);
      const exe = process.platform === "win32" ? ".exe" : "";
      const pair = { ffmpeg: path.join(dir, `ffmpeg${exe}`), ffprobe: path.join(dir, `ffprobe${exe}`) };
      if (fs.statSync(pair.ffmpeg).isFile() && fs.statSync(pair.ffprobe).isFile()) return pair;
    } catch {
      /* try the next place */
    }
  }
  const ffmpeg = findOnPath("ffmpeg", env);
  const ffprobe = findOnPath("ffprobe", env);
  return ffmpeg && ffprobe ? { ffmpeg, ffprobe } : null;
}

function run(program: string, args: string[], timeoutMs: number, binary: false): Promise<{ stdout: string; stderr: string }>;
function run(program: string, args: string[], timeoutMs: number, binary: true): Promise<{ stdout: Buffer; stderr: string }>;
function run(program: string, args: string[], timeoutMs: number, binary: boolean): Promise<{ stdout: string | Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(program, args, { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, windowsHide: true, encoding: binary ? "buffer" : "utf8", env: childEnv() }, (error, stdout, stderr) => {
      const err = String(stderr);
      if (error) {
        const killed = (error as { killed?: boolean }).killed === true;
        return reject(new MediaError(killed ? "Reading the file took too long, so it was stopped." : "The file could not be read as video or audio."));
      }
      resolve({ stdout, stderr: err });
    });
  });
}

function localFile(file: string): string {
  if (!path.isAbsolute(file)) throw new MediaError("The media file is not on this computer.");
  try {
    if (!fs.statSync(file).isFile()) throw new Error();
  } catch {
    throw new MediaError("The media file was not found on this computer. It may have been moved or be offline.");
  }
  return file;
}

/** Loudness in dB of the quietest half second that is not digital silence, or null when there is none. */
function quietestStretch(levels: Float32Array): number | null {
  const size = Math.round(0.5 / LEVEL_HOP_SECONDS);
  let best = Infinity;
  let sum = 0;
  let run = 0;
  for (let i = 0; i < levels.length; i++) {
    if (levels[i]! < -95) {
      sum = run = 0;
      continue;
    }
    sum += 10 ** (levels[i]! / 10);
    if (++run > size) sum -= 10 ** (levels[i - size]! / 10);
    if (run >= size) best = Math.min(best, sum / size);
  }
  return best === Infinity ? null : 10 * Math.log10(Math.max(best, 1e-10));
}

const window = (range: Range | null) => (range ? ["-ss", String(range.from), "-t", String(Math.max(0.01, range.to - range.from))] : []);

export function createMedia(programs: { ffmpeg: string; ffprobe: string }): Media {
  return {
    async probe(file) {
      const { stdout } = await run(
        programs.ffprobe,
        ["-v", "error", ...LOCAL_ONLY, "-show_entries", "format=duration:stream=codec_type,width,height,avg_frame_rate", "-of", "json", localFile(file)],
        20_000,
        false,
      );
      let parsed: { format?: { duration?: string }; streams?: Array<{ codec_type?: string; width?: number; height?: number; avg_frame_rate?: string }> };
      try {
        parsed = JSON.parse(stdout) as typeof parsed;
      } catch {
        throw new MediaError("The file could not be read as video or audio.");
      }
      const duration = Number(parsed.format?.duration);
      const video = parsed.streams?.find((stream) => stream.codec_type === "video" && stream.width && stream.height);
      const [num, den] = (video?.avg_frame_rate ?? "").split("/").map(Number);
      return {
        durationSeconds: Number.isFinite(duration) && duration > 0 ? duration : null,
        video: video ? { width: video.width!, height: video.height!, frameRate: num && den ? num / den : null } : null,
        hasAudio: parsed.streams?.some((stream) => stream.codec_type === "audio") === true,
      };
    },

    async frames(file, atSeconds, maxWidth = 768) {
      const input = localFile(file);
      const out: Array<{ atSeconds: number; jpeg: Buffer }> = [];
      for (const at of atSeconds) {
        const args = ["-v", "error", ...LOCAL_ONLY, "-ss", String(Math.max(0, at)), "-i", input, "-frames:v", "1", "-vf", `scale='min(${maxWidth},iw)':-2`, "-q:v", "5", "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"];
        const { stdout } = await run(programs.ffmpeg, args, 30_000, true);
        if (stdout.length > 0) out.push({ atSeconds: at, jpeg: stdout });
      }
      return out;
    },

    async scenes(file, threshold, range) {
      const args = ["-v", "info", ...LOCAL_ONLY, ...window(range), "-i", localFile(file), "-an", "-vf", `scale=320:-2,select='gt(scene,${threshold})',showinfo`, "-f", "null", "-"];
      const { stderr } = await run(programs.ffmpeg, args, 180_000, false);
      const offset = range?.from ?? 0;
      return [...stderr.matchAll(/pts_time:([\d.]+)/g)].slice(0, MAX_RESULTS).map((match) => Number(match[1]) + offset);
    },

    async silence(file, noiseDb, minSeconds, range) {
      const args = ["-v", "info", ...LOCAL_ONLY, ...window(range), "-i", localFile(file), "-vn", "-af", `silencedetect=noise=${noiseDb}dB:d=${minSeconds}`, "-f", "null", "-"];
      const { stderr } = await run(programs.ffmpeg, args, 180_000, false);
      const offset = range?.from ?? 0;
      const starts = [...stderr.matchAll(/silence_start: (-?[\d.]+)/g)].map((match) => Math.max(0, Number(match[1])));
      const ends = [...stderr.matchAll(/silence_end: ([\d.]+)/g)].map((match) => Number(match[1]));
      return starts.slice(0, MAX_RESULTS).map((start, index) => ({ start: start + offset, end: (ends[index] ?? (range ? range.to - range.from : start)) + offset }));
    },

    async audio(file, range, outFile) {
      await run(programs.ffmpeg, ["-y", "-v", "error", ...LOCAL_ONLY, ...window(range), "-i", localFile(file), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-f", "wav", outFile], 600_000, false);
    },

    async cleanSound(file, range, strength, outFile) {
      // The remover has to know how loud the noise is, so the quietest half second is measured first.
      // (Letting it follow the noise by itself, or evening out loud and quiet parts, brought the noise back up.)
      const floor = quietestStretch(await this.levels(file, range));
      // Rumble and mains hum lie below the voice. The measurement misses the highest pitches, hence the margin.
      const filters = ["highpass=f=80", "highpass=f=80", ...(floor === null ? [] : [`afftdn=nr=${CLEAN_STRENGTH[strength]}:nf=${Math.max(-80, Math.min(-20, floor + 14)).toFixed(1)}`])];
      const half = `${outFile}.part.wav`;
      try {
        const { stderr } = await run(programs.ffmpeg, ["-y", "-v", "info", "-nostats", ...LOCAL_ONLY, ...window(range), "-i", localFile(file), "-vn", "-af", [...filters, "ebur128=framelog=quiet"].join(","), "-ar", "48000", "-c:a", "pcm_f32le", "-f", "wav", half], 45 * 60_000, false);
        // One gain for the whole recording, to -16 LUFS (usual for speech online); the limiter only catches stray peaks.
        const loudness = Number(/Summary:[\s\S]*?I:\s*(-?[\d.]+) LUFS/.exec(stderr)?.[1] ?? NaN);
        const gain = Number.isFinite(loudness) && loudness > -60 ? Math.max(-20, Math.min(20, -16 - loudness)) : 0;
        await run(programs.ffmpeg, ["-y", "-v", "error", ...LOCAL_ONLY, "-i", half, "-af", `volume=${gain.toFixed(2)}dB,alimiter=limit=0.84:level=disabled:latency=1`, "-c:a", "pcm_s16le", "-f", "wav", outFile], 45 * 60_000, false);
      } finally {
        fs.rmSync(half, { force: true });
      }
    },

    levels(file, range) {
      const input = localFile(file);
      const samplesPerHop = Math.round(LEVEL_RATE * LEVEL_HOP_SECONDS);
      const limit = range ? [] : ["-t", String(MAX_LEVEL_SECONDS)];
      // The sound is read as a stream and reduced to one number per hop as it arrives, so a long file never sits in memory.
      return new Promise<Float32Array>((resolve, reject) => {
        const child = spawn(programs.ffmpeg, ["-v", "error", ...LOCAL_ONLY, ...window(range), ...limit, "-i", input, "-vn", "-ac", "1", "-ar", String(LEVEL_RATE), "-f", "s16le", "pipe:1"], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
        const out: number[] = [];
        let sum = 0;
        let count = 0;
        let odd: number | null = null;
        const timer = setTimeout(() => child.kill(), 600_000);
        child.stdout.on("data", (chunk: Buffer) => {
          let i = 0;
          if (odd !== null && chunk.length > 0) {
            const sample = ((chunk[0]! << 8) | odd) << 16 >> 16;
            sum += sample * sample;
            count += 1;
            odd = null;
            i = 1;
          }
          for (; i + 1 < chunk.length; i += 2) {
            const sample = chunk.readInt16LE(i);
            sum += sample * sample;
            if (++count === samplesPerHop) {
              out.push(sum === 0 ? -100 : Math.max(-100, 10 * Math.log10(sum / count / (32768 * 32768))));
              sum = 0;
              count = 0;
            }
          }
          if (i < chunk.length) odd = chunk[i]!;
        });
        child.on("error", () => (clearTimeout(timer), reject(new MediaError("The file could not be read as video or audio."))));
        child.on("close", (code, signal) => {
          clearTimeout(timer);
          if (signal) return reject(new MediaError("Reading the file took too long, so it was stopped."));
          if (code !== 0 && out.length === 0) return reject(new MediaError("The sound of this file could not be read."));
          resolve(Float32Array.from(out));
        });
      });
    },

    async make(spec, file, outFile, extra = {}) {
      const input = localFile(file);
      const info = await this.probe(input);
      const { args } = makeCommand(spec, { seconds: info.durationSeconds, width: info.video?.width ?? null, height: info.video?.height ?? null, frameRate: info.video?.frameRate ?? null, hasAudio: info.hasAudio }, { input, output: outFile, ...(extra.look ? { look: localFile(extra.look) } : {}), ...(extra.sound ? { sound: localFile(extra.sound) } : {}) });
      const write = (words: string[]) => run(programs.ffmpeg, ["-y", "-v", "error", "-nostats", ...LOCAL_ONLY, ...words], 60 * 60_000, false);
      try {
        await write(args).catch((error: unknown) => {
          // The FFmpeg that comes with Vibe Editor has this encoder; one the person installed may have the other.
          if (!args.includes("libopenh264")) throw error;
          return write(args.map((word) => (word === "libopenh264" ? "libx264" : word)));
        });
      } catch (error) {
        throw error instanceof MediaError && /too long/.test(error.message) ? error : new MediaError("FFmpeg could not make that file from this source.");
      }
      if (!fs.existsSync(outFile) || fs.statSync(outFile).size === 0) throw new MediaError("FFmpeg made an empty file.");
    },

    async hear(file, range) {
      const input = localFile(file);
      const { stdout } = await run(programs.ffmpeg, ["-v", "error", ...LOCAL_ONLY, ...window(range), "-i", input, "-filter_complex", "[0:a:0]aformat=channel_layouts=mono,showspectrumpic=s=1200x420:legend=1:scale=log:fscale=log:color=magma[v]", "-map", "[v]", "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1"], 180_000, true);
      const { stderr } = await run(programs.ffmpeg, ["-v", "info", "-nostats", ...LOCAL_ONLY, ...window(range), "-i", input, "-vn", "-af", "ebur128=framelog=quiet:peak=true", "-f", "null", "-"], 180_000, false);
      const number = (pattern: RegExp) => {
        const value = Number(pattern.exec(stderr)?.[1] ?? NaN);
        return Number.isFinite(value) ? value : null;
      };
      return { picture: stdout, lufs: number(/Summary:[\s\S]*?I:\s*(-?[\d.]+) LUFS/), peakDb: number(/True peak:\s*Peak:\s*(-?[\d.]+) dBFS/) };
    },

    async sheet(file, atSeconds, columns, cellWidth = 384) {
      const input = localFile(file);
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-sheet-"));
      try {
        const shown: number[] = [];
        for (const at of atSeconds) {
          const target = path.join(dir, `f_${String(shown.length).padStart(3, "0")}.jpg`);
          await run(programs.ffmpeg, ["-y", "-v", "error", ...LOCAL_ONLY, "-ss", String(Math.max(0, at)), "-i", input, "-frames:v", "1", "-vf", `scale=${cellWidth}:-2`, "-q:v", "4", target], 30_000, false).catch(() => undefined);
          if (fs.existsSync(target) && fs.statSync(target).size > 0) shown.push(at);
          else fs.rmSync(target, { force: true });
        }
        if (shown.length === 0) return null;
        const rows = Math.ceil(shown.length / columns);
        const { stdout } = await run(programs.ffmpeg, ["-v", "error", ...LOCAL_ONLY, "-framerate", "1", "-i", path.join(dir, "f_%03d.jpg"), "-vf", `tile=${columns}x${rows}:padding=4:color=white`, "-frames:v", "1", "-q:v", "4", "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"], 60_000, true);
        return stdout.length > 0 ? { jpeg: stdout, shown } : null;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
