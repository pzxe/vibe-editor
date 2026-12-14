// Graphics Vibe Editor renders: what each one is, the files it became, and the work of making it.
//
// A graphic is identified by what it is made from (template or page, settings, size, length),
// so asking for the same graphic twice makes it once. Files live in <dataDir>/graphics/<id>/ and
// are never deleted by the bridge: once a graphic is on a timeline, the project points at its file.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { GRAPHIC_ID } from "@vibe/protocol";
import { GRAPHIC_FILE, PREVIEW_FILE, RenderError, render as realRender } from "@vibe/renderer";
import type { RenderJob, RenderResult } from "@vibe/renderer";
import { z } from "zod";
import type { Logger } from "../logger.ts";

const GraphicSchema = z.object({
  id: z.string().regex(GRAPHIC_ID),
  /** the name it has on the timeline */
  title: z.string().min(1).max(120),
  /** a built-in template's id, or null for a page written for this graphic */
  template: z.string().max(64).nullable(),
  /** the settings as they were asked for, with times in timeline seconds */
  settings: z.unknown(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: z.number().positive(),
  durationSeconds: z.number().positive(),
  /** where on the timeline it was made to start; its timed events are measured from here */
  startsAtSeconds: z.number().nonnegative(),
  frames: z.number().int().positive(),
  /** frames where the picture's state changed, for choosing which frames to show */
  changesAt: z.array(z.number().int().nonnegative()).max(2000),
  bytes: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type Graphic = z.infer<typeof GraphicSchema>;

export interface GraphicRequest {
  title: string;
  template: string | null;
  settings: unknown;
  /** the page to draw, complete */
  html: string;
  /** what the page is given as its settings (times already measured from the graphic's start) */
  params: unknown;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  startsAtSeconds: number;
  /** it covers the picture with soft colour or grain (see RenderJob.soft) */
  soft?: boolean;
}

export type GraphicOutcome = { status: "done"; graphic: Graphic } | { status: "working"; fraction: number } | { status: "failed"; message: string };

export interface Graphics {
  /** Makes the graphic, or joins the work if it is already being made. Waits up to `waitMs`, then answers "working"; the work carries on. */
  create(request: GraphicRequest, waitMs: number): Promise<GraphicOutcome>;
  get(id: string): Graphic | null;
  /** the video with transparency that goes on the timeline */
  file(id: string): string | null;
  /** the small copy shown in the chat */
  preview(id: string): string | null;
  /** the page a graphic was drawn from, so a new version can start from it */
  page(id: string): string | null;
  /** the graphic a media file belongs to, if it is one of ours */
  byFile(file: string): Graphic | null;
  stop(): void;
}

export interface GraphicsOptions {
  dataDir: string;
  browser: string;
  ffmpeg: string;
  log: Logger;
  /** for tests: stands in for the real renderer */
  render?: (job: RenderJob) => Promise<RenderResult>;
}

export function createGraphics(options: GraphicsOptions): Graphics {
  const root = path.join(options.dataDir, "graphics");
  fs.mkdirSync(root, { recursive: true });
  const render = options.render ?? realRender;
  const jobs = new Map<string, { promise: Promise<GraphicOutcome>; fraction: number }>();
  const stopper = new AbortController();
  let queue: Promise<unknown> = Promise.resolve();

  const dir = (id: string) => path.join(root, id);
  const get = (id: string): Graphic | null => {
    if (!GRAPHIC_ID.test(id)) return null;
    try {
      const graphic = GraphicSchema.parse(JSON.parse(fs.readFileSync(path.join(dir(id), "graphic.json"), "utf8")));
      return graphic.id === id && fs.existsSync(path.join(dir(id), GRAPHIC_FILE)) ? graphic : null;
    } catch {
      return null;
    }
  };
  const existing = (id: string, name: string) => (get(id) && fs.existsSync(path.join(dir(id), name)) ? path.join(dir(id), name) : null);

  async function make(id: string, request: GraphicRequest, job: { fraction: number }): Promise<GraphicOutcome> {
    const started = Date.now();
    try {
      fs.mkdirSync(dir(id), { recursive: true });
      fs.writeFileSync(path.join(dir(id), "page.html"), request.html);
      const result = await render({
        html: request.html,
        params: request.params,
        width: request.width,
        height: request.height,
        fps: request.fps,
        durationSeconds: request.durationSeconds,
        outDir: dir(id),
        browser: options.browser,
        ffmpeg: options.ffmpeg,
        ...(request.soft ? { soft: true } : {}),
        signal: stopper.signal,
        onProgress: (fraction) => (job.fraction = fraction),
      });
      const graphic: Graphic = {
        id,
        title: request.title,
        template: request.template,
        settings: request.settings,
        width: request.width,
        height: request.height,
        fps: request.fps,
        durationSeconds: result.frames / request.fps,
        startsAtSeconds: request.startsAtSeconds,
        frames: result.frames,
        changesAt: [...new Set(result.states.map((state) => state.frame))].slice(0, 2000),
        bytes: result.bytes,
        createdAt: new Date().toISOString(),
      };
      // Written last: a graphic exists only once its record does.
      fs.writeFileSync(path.join(dir(id), "graphic.json"), JSON.stringify(graphic, null, 2));
      options.log.info("graphic.rendered", { id, template: request.template ?? "custom", frames: result.frames, drawn: result.drawn, bytes: result.bytes, ms: Date.now() - started });
      return { status: "done", graphic };
    } catch (error) {
      const known = error instanceof RenderError;
      options.log.warn("graphic.failed", { id, template: request.template ?? "custom", error: error as Error });
      fs.rmSync(dir(id), { recursive: true, force: true });
      return { status: "failed", message: known ? (error as Error).message : "The graphic could not be rendered. The bridge log has the reason." };
    }
  }

  return {
    get,
    file: (id) => existing(id, GRAPHIC_FILE),
    preview: (id) => existing(id, PREVIEW_FILE),
    page: (id) => {
      const file = existing(id, "page.html");
      return file ? fs.readFileSync(file, "utf8") : null;
    },
    byFile: (file) => {
      const resolved = path.resolve(file);
      if (path.basename(resolved) !== GRAPHIC_FILE || path.dirname(path.dirname(resolved)).toLowerCase() !== path.resolve(root).toLowerCase()) return null;
      return get(path.basename(path.dirname(resolved)));
    },
    stop: () => stopper.abort(),
    create: async (request, waitMs) => {
      const { title: _title, startsAtSeconds: _start, settings: _settings, template: _template, ...drawn } = request;
      // The id covers everything that decides the pixels, and the title, since that is the clip's name.
      const id = `gfx-${createHash("sha256").update(JSON.stringify({ ...drawn, title: request.title })).digest("hex").slice(0, 16)}`;
      const ready = get(id);
      if (ready) return { status: "done", graphic: ready };
      let job = jobs.get(id);
      if (!job) {
        const entry = { fraction: 0, promise: null as unknown as Promise<GraphicOutcome> };
        // One render at a time: each one runs a browser and an encoder.
        entry.promise = (queue = queue.then(() => make(id, request, entry))) as Promise<GraphicOutcome>;
        void entry.promise.finally(() => jobs.delete(id));
        jobs.set(id, entry);
        job = entry;
      }
      const current = job;
      let timer: NodeJS.Timeout | undefined;
      const waited = new Promise<GraphicOutcome>((resolve) => (timer = setTimeout(() => resolve({ status: "working", fraction: current.fraction }), Math.max(0, waitMs))));
      return Promise.race([current.promise, waited]).finally(() => clearTimeout(timer));
    },
  };
}
