// Helpers: large or separately licensed things that are fetched only when the person asks for
// them (speech recognition). services/helpers.json names every
// file exactly, with its size and fingerprint. A file whose fingerprint differs is thrown away.
//
// A helper is built up in a "-partial" folder and renamed into place at the end, so it is
// either there and complete or not there at all.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { HelperId, HelperInfo } from "@vibe/protocol";
import type { Logger } from "../logger.ts";
import { DownloadError as HelperError, download, unpack } from "../files/download.ts";
import { Refusal } from "../plans/manager.ts";

const inside = z.string().regex(/^[a-z][a-z0-9_.-]*(\/[a-z][a-z0-9_.-]*)*$/i).refine((value) => !value.includes(".."));
const FileSchema = z.object({
  name: z.string(),
  url: z.string().url(),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  sha512: z.string().regex(/^[0-9a-f]{128}$/).optional(),
  /** an archive: the folder to unpack it into */
  unpack: inside.optional(),
  /** leading folders inside the archive to drop */
  strip: z.number().int().optional(),
  /** not an archive: where the file goes */
  file: inside.optional(),
}).refine((file) => (file.sha256 ?? file.sha512) !== undefined, "a fingerprint is required").refine((file) => (file.unpack === undefined) !== (file.file === undefined), "either unpack or file");
export const CatalogSchema = z.object({ speech: z.object({ files: z.array(FileSchema).min(1) }), "speech-accurate": z.object({ files: z.array(FileSchema).min(1) }).optional() });
export type Catalog = Partial<z.infer<typeof CatalogSchema>>;

const NO_SPACE = "There is not enough free space on the disk.";
const DOES_NOT_RUN = "The download finished, but it does not run on this computer.";
const COULD_NOT_WRITE = "The download could not be saved. See the bridge log.";

export interface Helpers {
  list(): HelperInfo[];
  /** the helper's folder, or null when it is not installed */
  dir(id: HelperId): string | null;
  /** Starts the download. Resolves when it has finished, failed or been cancelled; never rejects after it has started. */
  install(id: HelperId): Promise<void>;
  cancel(id: HelperId): void;
  remove(id: HelperId): Promise<void>;
  stop(): void;
}

export interface HelperOptions {
  dataDir: string;
  catalog: Catalog;
  log: Logger;
  onChange(): void;
  /** called after installing and after removing. Returning false means "it does not work here": the helper is taken off again. */
  changed?(id: HelperId): Promise<boolean>;
  /** stops whatever is using the helper, so its files can be deleted */
  release?(id: HelperId): void;
  /** for tests */
  fetch?: typeof fetch;
}

export function createHelpers(options: HelperOptions): Helpers {
  const { catalog, log } = options;
  const get = options.fetch ?? fetch;
  const root = path.join(options.dataDir, "helpers");
  const filesOf = (id: HelperId) => catalog[id]?.files ?? [];
  const place = (id: HelperId) => path.join(root, id);
  const total = (id: HelperId) => filesOf(id).reduce((sum, file) => sum + file.bytes, 0);
  const running = new Map<HelperId, { abort: AbortController; done: number }>();
  const errors = new Map<HelperId, string>();
  // what a cut-short download left behind
  if (fs.existsSync(root)) for (const name of fs.readdirSync(root)) if (name.endsWith("-partial")) fs.rmSync(path.join(root, name), { recursive: true, force: true });

  const wipe = (dir: string) => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  const installed = (id: HelperId) => fs.existsSync(path.join(place(id), "installed.json"));

  async function build(id: HelperId, job: { abort: AbortController; done: number }): Promise<void> {
    const partial = `${place(id)}-partial`;
    const signal = job.abort.signal;
    let told = 0;
    try {
      await wipe(partial);
      fs.mkdirSync(partial, { recursive: true });
      const disk = fs.statfsSync(partial);
      // room for the archives and what comes out of them
      if (disk.bavail * disk.bsize < total(id) * 2 + 200 * 1024 * 1024) throw new HelperError(NO_SPACE);
      for (const file of filesOf(id)) {
        signal.throwIfAborted();
        const target = file.file ? path.join(partial, file.file) : path.join(partial, "download.tmp");
        fs.mkdirSync(path.dirname(target), { recursive: true });
        await download(file, target, {
          signal,
          log,
          fetch: get,
          onBytes: (n) => {
            job.done += n;
            if (Date.now() - told < 500) return;
            told = Date.now();
            options.onChange();
          },
        });
        if (file.unpack === undefined) continue;
        await unpack(target, path.join(partial, file.unpack), file.strip ?? 0, signal);
        fs.rmSync(target);
      }
      if (id === "speech") {
        // The embeddable Python looks only where this file says.
        const python = path.join(partial, "python");
        for (const name of fs.readdirSync(python).filter((entry) => entry.endsWith("._pth"))) fs.appendFileSync(path.join(python, name), "\npackages\n");
      }
      signal.throwIfAborted();
      fs.writeFileSync(path.join(partial, "installed.json"), JSON.stringify({ at: new Date().toISOString(), files: filesOf(id).map((file) => file.name) }, null, 2));
      await wipe(place(id));
      fs.renameSync(partial, place(id));
      if (options.changed && !(await options.changed(id))) {
        options.release?.(id);
        await wipe(place(id));
        throw new HelperError(DOES_NOT_RUN);
      }
      log.info("helper.installed", { id });
    } catch (error) {
      await wipe(partial).catch(() => {});
      if (signal.aborted) return void log.info("helper.cancelled", { id });
      log.warn("helper.failed", { id, error: error as Error });
      errors.set(id, error instanceof HelperError ? error.message : COULD_NOT_WRITE);
    }
  }

  return {
    list: () =>
      (Object.keys(catalog) as HelperId[]).map((id) => {
        const job = running.get(id);
        return { id, state: job ? "downloading" : installed(id) ? "installed" : "absent", bytes: total(id), done: job?.done ?? 0, error: errors.get(id) ?? null };
      }),
    dir: (id) => (installed(id) ? place(id) : null),
    async install(id) {
      if (running.size > 0) throw new Refusal("helper_busy", "Another download is still running.");
      if (installed(id) || filesOf(id).length === 0) return;
      errors.delete(id);
      const job = { abort: new AbortController(), done: 0 };
      running.set(id, job);
      options.onChange();
      await build(id, job);
      running.delete(id);
      options.onChange();
    },
    cancel: (id) => running.get(id)?.abort.abort(),
    async remove(id) {
      if (running.has(id)) throw new Refusal("helper_busy", "Another download is still running.");
      options.release?.(id);
      // First the marker: whatever happens next, a half-deleted helper is never used.
      fs.rmSync(path.join(place(id), "installed.json"), { force: true });
      await wipe(place(id));
      errors.delete(id);
      await options.changed?.(id);
      log.info("helper.removed", { id });
      options.onChange();
    },
    stop() {
      for (const job of running.values()) job.abort.abort();
    },
  };
}
