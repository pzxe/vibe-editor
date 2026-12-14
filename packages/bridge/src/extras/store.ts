// Plugins and packs by other makers, for Premiere itself. services/extras.json names each one:
// who makes it, its licence, and one file of one release with its size and fingerprint. The file
// comes from the maker's own release page when the person presses Install; Vibe Editor hosts none.
//
// Where each kind goes:
//   panel      the Windows account's folder for panels. Only signed ones: Adobe's check of
//              signatures is never switched off, not even when a maker's instructions say so.
//   effect     Adobe's shared folder for effects  } these need an administrator, which Windows asks for
//   sound      Windows' shared folder for VST3    } (place.ts)
//   template   the account's Motion Graphics Templates
//   look       the account's LUTs, which Lumetri Color lists
//   media      an ordinary folder under Videos: clips, pictures and sounds
//   uxp        handed to Adobe's Creative Cloud app, the only thing that installs those
//   installer  the maker's own installer is opened; the person goes through it
//   link       cannot be installed from here; only the maker's page is offered
//
// Nothing is remembered about what is installed: it is installed when its files are there.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { ExtraGroupSchema, ExtraKindSchema } from "@vibe/protocol";
import type { ExtraInfo } from "@vibe/protocol";
import { childEnv } from "@vibe/renderer";
import { DownloadError, download, unpack, unpackMsi } from "../files/download.ts";
import type { Logger } from "../logger.ts";
import { Refusal } from "../plans/manager.ts";
import { panelsFolder } from "../setup/panel.ts";
import { IN_USE, NOT_PLACED, PLACED, sha256, sharedFolders } from "./place.ts";
import type { PlaceJob, SharedFolders } from "./place.ts";

const fileName = z.string().min(1).max(120).refine((value) => !/[\\/:*?"<>|]|^\.|\.$/.test(value), "a plain file name");
const inside = z.string().max(300).refine((value) => !value.split("/").includes("..") && !/^\/|\\|:/.test(value), "a path inside the archive");
const ItemSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/),
    name: z.string().min(1).max(60),
    publisher: z.string().min(1).max(60),
    licence: z.string().min(1).max(40),
    version: z.string().max(20),
    kind: ExtraKindSchema,
    group: ExtraGroupSchema,
    about: z.string().min(1).max(120),
    page: z.string().url().startsWith("https://"),
    url: z.string().url().startsWith("https://").optional(),
    bytes: z.number().int().positive().optional(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    /** panel, media: the folder it becomes. uxp: the plugin's own id. */
    folder: fileName.optional(),
    /** what is taken out of the archive (a file or a folder; "" is the download itself) and what it is called afterwards */
    parts: z.array(z.object({ from: inside, to: fileName })).min(1).optional(),
    /** installer: how Windows lists the program */
    program: z.string().optional(),
  })
  .strict()
  .refine((item) => item.kind === "link" || (item.url && item.bytes && item.sha256), "a download needs its address, size and fingerprint")
  .refine((item) => !["panel", "media", "uxp"].includes(item.kind) || item.folder, "folder is missing")
  .refine((item) => !["effect", "sound", "template", "look"].includes(item.kind) || item.parts, "parts are missing")
  .refine((item) => item.kind !== "installer" || item.program, "program is missing");
export const ExtrasSchema = z.object({ items: z.array(ItemSchema).max(300) }).refine(({ items }) => new Set(items.map((item) => item.id)).size === items.length, "ids must differ");
export type Extra = z.infer<typeof ItemSchema>;

const NO_SPACE = "There is not enough free space on the disk.";
const NO_PERMISSION = "Windows was not given permission, so nothing was installed or removed.";
const CLOSE_PREMIERE = "Premiere Pro is using these files. Close it and try again.";
const NOT_INSTALLED = "It could not be installed. See the bridge log.";
const NOT_REMOVED = "It could not be removed. Close Premiere Pro and try again.";
const NOT_SIGNED = "This panel is not signed, so Premiere would refuse it. Nothing was installed.";
const NEEDS_CREATIVE_CLOUD = "Needs Adobe's Creative Cloud app, which was not found on this computer.";
const IN_CREATIVE_CLOUD = "Remove this one in Adobe's Creative Cloud app, under Plugins.";

export interface ExtraFolders extends SharedFolders {
  panels: string;
  templates: string;
  looks: string;
  media: string;
  /** where Creative Cloud puts the plugins it installs */
  uxp: string;
}

export function extraFolders(env: NodeJS.ProcessEnv = process.env): ExtraFolders {
  const roaming = path.join(env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), "Adobe");
  return {
    ...sharedFolders(env),
    panels: panelsFolder(env),
    templates: path.join(roaming, "Common", "Motion Graphics Templates"),
    looks: path.join(roaming, "Common", "LUTs", "Creative"),
    media: path.join(os.homedir(), "Videos", "Vibe Editor packs"),
    uxp: path.join(roaming, "UXP", "Plugins", "External"),
  };
}

export interface Extras {
  list(): ExtraInfo[];
  /** Looks again at which programs Windows has installed. */
  check(): Promise<void>;
  /** Downloads and installs; several wait for one another. Resolves when it is over; a failure is in list(). */
  install(id: string): Promise<void>;
  cancel(id: string): void;
  remove(id: string): Promise<void>;
  /** Opens the folder it is in. */
  open(id: string): void;
  /** Opens its maker's page. */
  page(id: string): void;
  /** The clips, pictures, sounds and templates of an installed pack, for Claude to use. */
  files(id: string): Array<{ ref: string; file: string }>;
  file(ref: string): string | null;
  stop(): void;
}

export interface ExtrasOptions {
  dataDir: string;
  items: Extra[];
  log: Logger;
  onChange(): void;
  /** runs the copying with the administrator's permission; gives its exit code, or null when permission was refused */
  place(job: PlaceJob): Promise<number | null>;
  /** opens a file, folder or address the way a double click would */
  openWith(target: string): void;
  /** for tests */
  folders?: ExtraFolders;
  fetch?: typeof fetch;
  programs?(): Promise<string[]>;
  creativeCloud?(): boolean;
}

const MEDIA = /\.(mp4|mov|mxf|png|jpe?g|tiff?|wav|mp3|aiff?)$/i;
const filesUnder = (folder: string) =>
  fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .sort();

export function createExtras(options: ExtrasOptions): Extras {
  const { log } = options;
  const folders = options.folders ?? extraFolders();
  const creativeCloud = options.creativeCloud ?? hasCreativeCloud;
  const byId = new Map(options.items.map((item) => [item.id, item]));
  const jobs = new Map<string, { state: "waiting" | "downloading" | "installing"; abort: AbortController; done: number }>();
  const errors = new Map<string, string>();
  const work = path.join(options.dataDir, "extras");
  let programs: string[] = [];
  let queue: Promise<void> = Promise.resolve();
  // what a cut-short download left behind
  try {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  } catch (error) {
    log.warn("extra.leftovers", { error: error as Error });
  }

  const get = (id: string): Extra => {
    const item = byId.get(id);
    if (!item) throw new Refusal("unknown_extra", "There is no such plugin.");
    return item;
  };
  /** The files and folders that are this item, once installed. */
  const targets = (item: Extra): string[] => {
    const each = (root: string) => item.parts!.map((part) => path.join(root, part.to));
    switch (item.kind) {
      case "panel":
        return [path.join(folders.panels, item.folder!)];
      case "media":
        return [path.join(folders.media, item.folder!)];
      case "effect":
        return each(folders.effects);
      case "sound":
        return each(folders.sounds);
      case "template":
        return each(folders.templates);
      case "look":
        return each(folders.looks);
      default:
        return [];
    }
  };
  const installed = (item: Extra): boolean => {
    if (item.kind === "installer") return programs.some((program) => program.toLowerCase().startsWith(item.program!.toLowerCase()));
    if (item.kind === "uxp") return fs.existsSync(folders.uxp) && fs.readdirSync(folders.uxp).some((entry) => entry.startsWith(`${item.folder}_`));
    const places = targets(item);
    return places.length > 0 && places.every((place) => fs.existsSync(place));
  };

  async function elevated(job: PlaceJob): Promise<void> {
    const code = await options.place(job);
    if (code === null) throw new DownloadError(NO_PERMISSION);
    if (code === IN_USE) throw new DownloadError(CLOSE_PREMIERE);
    if (code !== PLACED) throw new Error(`placing the files ended with ${code}`);
  }

  async function put(item: Extra, archive: string, partial: string, signal: AbortSignal): Promise<void> {
    if (item.kind === "uxp" || item.kind === "installer") {
      const keep = path.join(work, "opened");
      fs.mkdirSync(keep, { recursive: true });
      const file = path.join(keep, path.basename(archive));
      fs.rmSync(file, { force: true });
      fs.renameSync(archive, file);
      // Windows checks programs from the internet by this mark. Browsers leave it, so this does too.
      fs.writeFileSync(`${file}:Zone.Identifier`, `[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=${item.url}\r\n`);
      options.openWith(file);
      return;
    }
    const content = path.join(partial, "content");
    const whole = item.kind === "panel" || item.kind === "media";
    const bare = !whole && item.parts!.every((part) => part.from === "");
    if (!bare) await (archive.endsWith(".msi") ? unpackMsi(archive, content, signal) : unpack(archive, content, item.kind === "media" ? 1 : 0, signal));
    signal.throwIfAborted();

    const places = targets(item);
    if (whole) {
      if (item.kind === "panel" && !["META-INF/signatures.xml", "CSXS/manifest.xml"].every((file) => fs.existsSync(path.join(content, file)))) throw new DownloadError(NOT_SIGNED);
      const target = places[0]!;
      const fresh = `${target}.vibe-new`;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      try {
        await fs.promises.rm(fresh, { recursive: true, force: true });
        await fs.promises.cp(content, fresh, { recursive: true });
        await fs.promises.rm(target, { recursive: true, force: true, maxRetries: 3 });
        fs.renameSync(fresh, target);
      } finally {
        await fs.promises.rm(fresh, { recursive: true, force: true });
      }
      return;
    }
    const copy = item.parts!.flatMap((part, i) => {
      const from = bare ? archive : path.join(content, part.from);
      if (!fs.statSync(from).isDirectory()) return [{ from, to: places[i]! }];
      return filesUnder(from).map((file) => ({ from: path.join(from, file), to: path.join(places[i]!, file) }));
    });
    if (item.kind === "effect" || item.kind === "sound") {
      return elevated({ remove: places, copy: copy.map((file) => ({ ...file, sha256: sha256(fs.readFileSync(file.from)) })) });
    }
    for (const { from, to } of copy) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
  }

  async function run(item: Extra): Promise<void> {
    const job = jobs.get(item.id);
    if (!job || job.state !== "waiting") return;
    const { signal } = job.abort;
    const partial = path.join(work, item.id);
    try {
      job.state = "downloading";
      options.onChange();
      await fs.promises.rm(partial, { recursive: true, force: true });
      fs.mkdirSync(partial, { recursive: true });
      const disk = fs.statfsSync(partial);
      // room for the archive, what comes out of it, and the copy that stays
      if (disk.bavail * disk.bsize < item.bytes! * 3 + 100 * 1024 * 1024) throw new DownloadError(NO_SPACE);
      const archive = path.join(partial, path.basename(decodeURIComponent(new URL(item.url!).pathname)));
      let told = 0;
      await download({ name: item.name, url: item.url!, bytes: item.bytes!, sha256: item.sha256! }, archive, {
        signal,
        log,
        fetch: options.fetch ?? fetch,
        onBytes: (n) => {
          job.done += n;
          if (Date.now() - told < 250) return;
          told = Date.now();
          options.onChange();
        },
      });
      signal.throwIfAborted();
      job.state = "installing";
      options.onChange();
      await put(item, archive, partial, signal);
      if (targets(item).length > 0 && !installed(item)) throw new Error("the files are not where they were put");
      log.info("extra.installed", { id: item.id, version: item.version });
    } catch (error) {
      if (signal.aborted) return void log.info("extra.cancelled", { id: item.id });
      log.warn("extra.failed", { id: item.id, error: error as Error });
      const inUse = ["EBUSY", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "");
      errors.set(item.id, error instanceof DownloadError ? error.message : inUse ? CLOSE_PREMIERE : NOT_INSTALLED);
    } finally {
      await fs.promises.rm(partial, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
      jobs.delete(item.id);
      options.onChange();
    }
  }

  const files: Extras["files"] = (id) => {
    const item = get(id);
    if ((item.kind !== "media" && item.kind !== "template") || !installed(item)) return [];
    const places = targets(item);
    if (item.kind === "template") return places.map((file) => ({ ref: `ext:${id}/${path.basename(file)}`, file }));
    return filesUnder(places[0]!)
      .filter((file) => MEDIA.test(file))
      .map((file) => ({ ref: `ext:${id}/${file.replaceAll("\\", "/")}`, file: path.join(places[0]!, file) }));
  };

  return {
    list: () => {
      const cloud = creativeCloud();
      return options.items.map((item) => {
        const job = jobs.get(item.id);
        const there = installed(item);
        const lacking = item.kind === "uxp" && !there && !cloud;
        const { id, name, publisher, licence, version, kind, group, about } = item;
        return {
          ...{ id, name, publisher, licence, version, kind, group, about },
          bytes: item.bytes ?? 0,
          done: job?.done ?? 0,
          state: job?.state ?? (there ? "installed" : lacking ? "unavailable" : "absent"),
          error: errors.get(id) ?? (lacking ? NEEDS_CREATIVE_CLOUD : null),
        };
      });
    },
    async check() {
      if (options.items.some((item) => item.kind === "installer")) programs = await (options.programs ?? installedPrograms)();
    },
    async install(id) {
      const item = get(id);
      if (item.kind === "link") throw new Refusal("not_installable", "This one is installed from its maker's page.");
      if (item.kind === "uxp" && !creativeCloud()) throw new Refusal("no_creative_cloud", NEEDS_CREATIVE_CLOUD);
      if (jobs.has(id) || installed(item)) return;
      errors.delete(id);
      jobs.set(id, { state: "waiting", abort: new AbortController(), done: 0 });
      options.onChange();
      queue = queue.then(() => run(item));
      return queue;
    },
    cancel(id) {
      const job = jobs.get(id);
      // Once files are being put in place that is finished, not left half done.
      if (!job || job.state === "installing") return;
      job.abort.abort();
      if (job.state !== "waiting") return;
      jobs.delete(id);
      options.onChange();
    },
    async remove(id) {
      const item = get(id);
      if (jobs.has(id)) throw new Refusal("extra_busy", "It is still being installed.");
      errors.delete(id);
      // What another program installed is removed where that program, or Windows, keeps its list.
      if (item.kind === "installer") return options.openWith("ms-settings:appsfeatures");
      if (item.kind === "uxp") throw new Refusal("in_creative_cloud", IN_CREATIVE_CLOUD);
      const places = targets(item).filter((place) => fs.existsSync(place));
      if (places.length === 0) return;
      jobs.set(id, { state: "installing", abort: new AbortController(), done: 0 });
      options.onChange();
      try {
        if (item.kind === "effect" || item.kind === "sound") await elevated({ remove: places, copy: [] });
        else for (const place of places) await fs.promises.rm(place, { recursive: true, force: true, maxRetries: 3 });
        log.info("extra.removed", { id });
      } catch (error) {
        log.warn("extra.not_removed", { id, error: error as Error });
        errors.set(id, error instanceof DownloadError ? error.message : NOT_REMOVED);
      } finally {
        jobs.delete(id);
        options.onChange();
      }
    },
    open(id) {
      const target = targets(get(id))[0];
      if (target && fs.existsSync(target)) options.openWith(fs.statSync(target).isDirectory() ? target : path.dirname(target));
    },
    page: (id) => options.openWith(get(id).page),
    files,
    file: (ref) => {
      const id = /^ext:([a-z0-9-]+)\//.exec(ref)?.[1];
      return (id && byId.has(id) && files(id).find((entry) => entry.ref === ref)?.file) || null;
    },
    stop() {
      for (const job of jobs.values()) if (job.state !== "installing") job.abort.abort();
    },
  };
}

// ---------- Windows ----------

/** Creative Cloud brings a small program that installs .ccx files. */
function hasCreativeCloud(): boolean {
  const shared = process.env.CommonProgramFiles ?? "C:\\Program Files\\Common Files";
  return fs.existsSync(path.join(shared, "Adobe", "Adobe Desktop Common", "RemoteComponents", "UPI", "UnifiedPluginInstallerAgent", "UnifiedPluginInstallerAgent.exe"));
}

const system = (...parts: string[]) => path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", ...parts);

/** The names in Windows' own list of installed programs. */
async function installedPrograms(): Promise<string[]> {
  const roots = ["HKCU\\Software", "HKLM\\Software", "HKLM\\Software\\WOW6432Node"].map((root) => `${root}\\Microsoft\\Windows\\CurrentVersion\\Uninstall`);
  const query = (root: string) =>
    new Promise<string[]>((resolve) =>
      execFile(system("reg.exe"), ["query", root, "/s", "/v", "DisplayName"], { windowsHide: true, maxBuffer: 8_000_000, timeout: 15_000, env: childEnv() }, (_error, out) =>
        resolve([...String(out).matchAll(/DisplayName\s+REG_SZ\s+(.+?)\r?$/gm)].map((match) => match[1]!)),
      ),
    );
  return (await Promise.all(roots.map(query))).flat();
}

/** Only ever called with files this downloaded, its own folders and addresses from services/extras.json. */
export function openWithWindows(target: string): void {
  spawn(system("rundll32.exe"), ["url.dll,FileProtocolHandler", target], { detached: true, stdio: "ignore", env: childEnv() })
    .on("error", () => {})
    .unref();
}

/** What Windows calls "the operation was cancelled by the user". */
const REFUSED = 1223;

/** Starts "setup place" as administrator. Windows asks; saying no there gives null. */
export function placeAsAdministrator(dataDir: string, setup: string): ExtrasOptions["place"] {
  return (job) =>
    new Promise((resolve) => {
      const text = JSON.stringify(job);
      const file = path.join(dataDir, "extras", "place.json");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      const quoted = (value: string) => `'${value.replaceAll("'", "''")}'`;
      const args = [`"${setup}"`, "place", `"${file}"`, sha256(text)].map(quoted).join(",");
      const command = `try { $p = Start-Process -FilePath ${quoted(process.execPath)} -ArgumentList ${args} -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ErrorAction Stop; exit $p.ExitCode } catch { exit ${REFUSED} }`;
      execFile(system("WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", command], { windowsHide: true, env: childEnv() }, (error) => {
        fs.rmSync(file, { force: true });
        const code: unknown = error ? error.code : PLACED;
        resolve(code === REFUSED ? null : typeof code === "number" ? code : NOT_PLACED);
      });
    });
}
