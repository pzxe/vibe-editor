// Turns a page into a video with transparency: every frame is drawn at an exact time
// (frame / fps), captured, and handed to FFmpeg. The same page and settings give the same video.
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { RenderError, openPage, childEnv } from "./browser.ts";

export interface RenderJob {
  /** the page to draw; see templates/README.md for what a page may do */
  html: string;
  /** given to the page as window.VIBE.params */
  params: unknown;
  width: number;
  height: number;
  /** frames per second; may be fractional (29.97) */
  fps: number;
  durationSeconds: number;
  /** folder the two files are written into; created if needed */
  outDir: string;
  browser: string;
  ffmpeg: string;
  /** it covers the whole picture with soft colour or grain: a fixed quality keeps the file to a sensible size */
  soft?: boolean;
  onProgress?(fraction: number): void;
  signal?: AbortSignal;
}

export interface RenderResult {
  /** ProRes 4444 with an alpha channel: the file that goes on the timeline */
  file: string;
  /** a small copy over a grey grid, for showing in the chat */
  preview: string;
  frames: number;
  /** frames that were actually drawn; the rest repeated the frame before them */
  drawn: number;
  /** every frame where the page reported a new state, with that state */
  states: Array<{ frame: number; state: string }>;
  bytes: number;
}

export const MAX_SECONDS = 180;
export const MAX_FRAMES = 12_000;
/** No single graphic may hold the render queue longer than this. */
const MAX_RENDER_MS = 30 * 60_000;
/** How many returning pictures are kept in memory during one render. */
const MAX_LOOP_PICTURES = 48;
export const GRAPHIC_FILE = "graphic.mov";
export const PREVIEW_FILE = "preview.mp4";

/** Exact rational for the common broadcast rates, so 29.97 does not drift. */
function rate(fps: number): string {
  for (const base of [24, 30, 60, 120]) if (Math.abs(fps - (base * 1000) / 1001) < 0.01) return `${base * 1000}/1001`;
  return String(Math.round(fps * 1000) / 1000);
}

function run(program: string, args: string[], signal?: AbortSignal): { stdin: NodeJS.WritableStream; done: Promise<void>; kill(): void } {
  const child = spawn(program, args, { stdio: ["pipe", "ignore", "pipe"], windowsHide: true, signal, env: childEnv() });
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => (stderr = (stderr + chunk.toString("utf8")).slice(-2000)));
  child.stdin.on("error", () => {}); // reported through the exit code
  const done = new Promise<void>((resolve, reject) => {
    child.once("error", (error) => reject(new RenderError(`FFmpeg could not be started: ${error.message}`)));
    child.once("close", (code) => (code === 0 ? resolve() : reject(new RenderError(`FFmpeg could not write the video: ${stderr.trim().split("\n").pop() ?? `exit code ${code}`}`))));
  });
  return { stdin: child.stdin, done, kill: () => void child.kill() };
}

export async function render(job: RenderJob): Promise<RenderResult> {
  const { width, height, fps } = job;
  if (!(width >= 16 && width <= 4096 && height >= 16 && height <= 4096)) throw new RenderError("The picture size has to be between 16 and 4096 pixels each way.");
  if (!(fps >= 1 && fps <= 120)) throw new RenderError("The frame rate has to be between 1 and 120.");
  if (!(job.durationSeconds > 0 && job.durationSeconds <= MAX_SECONDS)) throw new RenderError(`A graphic can be at most ${MAX_SECONDS} seconds long.`);
  const frames = Math.max(1, Math.round(job.durationSeconds * fps));
  if (frames > MAX_FRAMES) throw new RenderError(`That is ${frames} frames; the most is ${MAX_FRAMES}. Make it shorter.`);

  fs.mkdirSync(job.outDir, { recursive: true });
  const file = path.join(job.outDir, GRAPHIC_FILE);
  const preview = path.join(job.outDir, PREVIEW_FILE);
  const page = await openPage(job.browser, job.html, { width, height, fps, frames, durationSeconds: frames / fps, params: job.params });
  const abort = () => page.close();
  job.signal?.addEventListener("abort", abort, { once: true });
  const states: RenderResult["states"] = [];
  let drawn = 0;
  let encoder: ReturnType<typeof run> | null = null;
  try {
    encoder = run(job.ffmpeg, ["-y", "-v", "error", "-f", "image2pipe", "-framerate", rate(fps), "-c:v", "png", "-i", "pipe:0", "-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le",
      // The pictures have 8 bits of transparency; storing 16 only makes the file larger.
      "-alpha_bits", "8", ...(job.soft ? ["-qscale:v", "9"] : []), "-vendor", "apl0", "-an", file], job.signal);
    let failed = false;
    encoder.done.catch(() => (failed = true));
    let last: Buffer | null = null;
    let lastState: string | null = null;
    // "loop:…" names a picture that comes back, such as one of eight frames of film grain: it is drawn once.
    const loops = new Map<string, Buffer>();
    const deadline = Date.now() + MAX_RENDER_MS;
    for (let frame = 0; frame < frames; frame++) {
      if (failed) break;
      if (Date.now() > deadline) throw new RenderError("The graphic took too long to draw, so it was stopped. Make it shorter or simpler.");
      if (job.signal?.aborted) throw new RenderError("The render was stopped.");
      const state = await page.seek(frame / fps, frame);
      // A page that names its states lets identical frames be reused instead of drawn again.
      if (last === null || state === null || state !== lastState) {
        const loop = state?.startsWith("loop:") ? state : null;
        const known = loop === null ? undefined : loops.get(loop);
        if (known) last = known;
        else {
          last = await page.capture();
          drawn += 1;
          if (loop !== null && loops.size < MAX_LOOP_PICTURES) loops.set(loop, last);
        }
        if (state !== null && loop === null && state !== lastState) states.push({ frame, state });
      }
      lastState = state;
      if (!encoder.stdin.write(last)) await once(encoder.stdin, "drain");
      if (frame % 15 === 0) job.onProgress?.(frame / frames);
    }
    encoder.stdin.end();
    await encoder.done;
  } catch (error) {
    // The encoder is still waiting for frames; without this it would outlive the render.
    encoder?.kill();
    await encoder?.done.catch(() => {});
    fs.rmSync(file, { force: true });
    throw error;
  } finally {
    job.signal?.removeEventListener("abort", abort);
    page.close();
  }

  // The chat copy: over a grey grid so transparency reads as transparency, small, and playable anywhere.
  const previewWidth = Math.min(width, 640) & ~1;
  await run(
    job.ffmpeg,
    ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=0x3a3a3a:s=${width}x${height}:r=${rate(fps)}`, "-i", file,
      "-filter_complex", `[0:v]drawgrid=w=${Math.round(width / 24)}:h=${Math.round(width / 24)}:t=2:c=0x474747[bg];[bg][1:v]overlay=shortest=1,scale=${previewWidth}:-2`,
      // VP9, not H.264: the FFmpeg that comes with Vibe Editor is the LGPL build, which has no x264.
      "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-row-mt", "1", "-crf", "34", "-b:v", "0", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", preview],
    job.signal,
  ).done;
  job.onProgress?.(1);
  return { file, preview, frames, drawn, states, bytes: fs.statSync(file).size };
}
