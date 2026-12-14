// The asset library: pictures, sounds and clips kept for use in edits, each with where it came
// from and its licence.
//
// Files live in `<dataDir>/library/files`, named by their own content, so the same file added
// twice is stored once. `assets.json` beside them is the index. Nothing here is deleted by the
// bridge: a Premiere project that uses an asset points at its file.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { ASSET_ID } from "@vibe/protocol";
import type { Logger } from "../logger.ts";
import type { Media } from "../media/ffmpeg.ts";
import { creditLine, UNKNOWN_LICENCE } from "./licence.ts";
import type { Licence } from "./licence.ts";
import { fetchAllowed, NetError, sniff } from "./net.ts";
import type { Fetch } from "./net.ts";
import { searchOpenverse, tidy } from "./providers/openverse.ts";
import type { WebResult } from "./providers/openverse.ts";
import { searchCommons } from "./providers/commons.ts";
import { sniffMedia } from "./links.ts";

const LicenceSchema = z.object({ id: z.string(), name: z.string(), url: z.string().nullable(), needsCredit: z.boolean(), shareAlike: z.boolean() });

export const AssetSchema = z.object({
  id: z.string().regex(ASSET_ID),
  title: z.string().min(1).max(200),
  media: z.enum(["image", "audio", "video"]),
  ext: z.string().regex(/^[a-z0-9]{1,8}$/),
  mime: z.string(),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /** null for a picture, or when the length could not be measured */
  seconds: z.number().positive().nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  tags: z.array(z.string().max(30)).max(12),
  /** where it came from: fetched from the web, or handed over by the person */
  source: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("web"), provider: z.string(), from: z.string(), pageUrl: z.string().nullable(), fileUrl: z.string() }),
    z.object({ kind: z.literal("person"), originalName: z.string() }),
  ]),
  creator: z.string().nullable(),
  /** `id` is "unknown" when Vibe Editor was never told the licence */
  licence: LicenceSchema,
  /** the line to put in a video's description; null when there is nobody to name */
  credit: z.string().nullable(),
  addedAt: z.string(),
  /** a cleaned copy of a recording's sound: which file, and the second of it where this copy starts */
  cleanedFrom: z.object({ file: z.string(), from: z.number() }).optional(),
});
export type Asset = z.infer<typeof AssetSchema>;

export class AssetError extends Error {}

const MAX_DOWNLOAD = 60_000_000;
const MAX_VIDEO = 400_000_000;
const MAX_THUMB = 3_000_000;
const MAX_REMEMBERED = 400;

export interface Found {
  /** res-… ; what Claude and the chat use to name a search result */
  ref: string;
  result: WebResult;
}

export interface Assets {
  /** whether searching the web is switched on */
  readonly webSearch: boolean;
  list(): Asset[];
  get(id: string): Asset | null;
  /** Where the file is. Only ever a path inside the library. */
  file(id: string): string | null;
  /** The asset a path on the timeline belongs to, if it is one of ours. */
  byFile(file: string): Asset | null;
  /** Assets in the library whose title, tags or author contain every word of the query. */
  find(query: string, media?: Asset["media"]): Asset[];
  /** Asks the provider. Results that cannot be used (licence, host, format) are counted, not returned. */
  searchWeb(query: string, media: WebResult["media"]): Promise<{ found: Found[]; dropped: number }>;
  result(ref: string): WebResult | null;
  /** Fetches a search result into the library. */
  addFromWeb(ref: string): Promise<{ asset: Asset; duplicate: boolean }>;
  /** Copies a file the person supplied into the library. */
  addFile(input: { file: string; name: string; media: Asset["media"]; mime: string; cleanedFrom?: Asset["cleanedFrom"] }): Promise<{ asset: Asset; duplicate: boolean }>;
  /** A small picture, or the sound itself, for the chat. */
  preview(ref: string): Promise<{ bytes: Buffer; mime: string } | { file: string; mime: string } | null>;
}

export interface AssetsOptions {
  dataDir: string;
  media: Media | null;
  log: Logger;
  webSearch: boolean;
  fetch?: Fetch;
}

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function createAssets(options: AssetsOptions): Assets {
  const dir = path.join(options.dataDir, "library");
  const filesDir = path.join(dir, "files");
  const indexFile = path.join(dir, "assets.json");
  const fetcher: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  fs.mkdirSync(filesDir, { recursive: true });

  const assets = new Map<string, Asset>();
  try {
    const stored = z.array(z.unknown()).parse(JSON.parse(fs.readFileSync(indexFile, "utf8")));
    for (const entry of stored) {
      const asset = AssetSchema.safeParse(entry);
      // An entry whose file is gone (deleted by hand) is forgotten rather than offered.
      if (asset.success && fs.existsSync(path.join(filesDir, `${asset.data.id}.${asset.data.ext}`))) assets.set(asset.data.id, asset.data);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") options.log.warn("assets.index_unreadable", {});
  }

  const save = () => {
    const temporary = `${indexFile}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify([...assets.values()], null, 2));
    fs.renameSync(temporary, indexFile);
  };
  const fileOf = (asset: Asset) => path.join(filesDir, `${asset.id}.${asset.ext}`);

  const remembered = new Map<string, WebResult>();
  const thumbs = new Map<string, { bytes: Buffer; mime: string }>();
  const fetched = new Map<string, Promise<Buffer>>();
  const remember = <T>(map: Map<string, T>, key: string, value: T, limit: number) => {
    map.delete(key);
    map.set(key, value);
    while (map.size > limit) map.delete(map.keys().next().value!);
  };
  /** The file of a search result, fetched once whether it is wanted for listening or for keeping. */
  const download = (ref: string, result: WebResult): Promise<Buffer> => {
    let pending = fetched.get(ref);
    if (!pending) {
      pending = fetchAllowed(result.fileUrl, { fetch: fetcher, maxBytes: result.media === "video" ? MAX_VIDEO : MAX_DOWNLOAD, timeoutMs: result.media === "video" ? 900_000 : 120_000 }).then((got) => got.bytes);
      remember(fetched, ref, pending, 8);
      pending.catch(() => fetched.delete(ref));
    }
    return pending;
  };

  const measure = async (file: string, media: Asset["media"]) => {
    if (!options.media) return { seconds: null, width: null, height: null };
    try {
      const info = await options.media.probe(file);
      return {
        seconds: media !== "image" && info.durationSeconds && info.durationSeconds > 0 ? Math.round(info.durationSeconds * 1000) / 1000 : null,
        width: info.video?.width ?? null,
        height: info.video?.height ?? null,
      };
    } catch {
      return { seconds: null, width: null, height: null };
    }
  };

  const store = async (bytes: Buffer | null, from: string | null, details: Omit<Asset, "id" | "bytes" | "sha256" | "seconds" | "width" | "height" | "addedAt"> & { seconds: number | null }): Promise<{ asset: Asset; duplicate: boolean }> => {
    const hash = crypto.createHash("sha256");
    if (bytes) hash.update(bytes);
    else await new Promise<void>((resolve, reject) => fs.createReadStream(from!).on("data", (chunk) => hash.update(chunk)).on("end", resolve).on("error", reject));
    const sha256 = hash.digest("hex");
    const id = `ast-${sha256.slice(0, 16)}`;
    const existing = assets.get(id);
    if (existing) return { asset: existing, duplicate: true };
    const target = path.join(filesDir, `${id}.${details.ext}`);
    if (bytes) fs.writeFileSync(target, bytes);
    else fs.copyFileSync(from!, target);
    const measured = await measure(target, details.media);
    const asset = AssetSchema.parse({ ...details, id, bytes: fs.statSync(target).size, sha256, seconds: measured.seconds ?? details.seconds, width: measured.width, height: measured.height, addedAt: new Date().toISOString() });
    assets.set(id, asset);
    save();
    options.log.info("assets.added", { id, media: asset.media, bytes: asset.bytes, source: asset.source.kind, licence: asset.licence.id });
    return { asset, duplicate: false };
  };

  return {
    webSearch: options.webSearch,
    list: () => [...assets.values()],
    get: (id) => assets.get(id) ?? null,
    file: (id) => {
      const asset = assets.get(id);
      return asset ? fileOf(asset) : null;
    },
    byFile(file) {
      const resolved = path.resolve(file);
      if (path.dirname(resolved).toLowerCase() !== path.resolve(filesDir).toLowerCase()) return null;
      return assets.get(path.basename(resolved, path.extname(resolved))) ?? null;
    },
    find(query, media) {
      const wanted = words(query);
      return [...assets.values()].filter((asset) => {
        if (media && asset.media !== media) return false;
        const have = new Set(words(`${asset.title} ${asset.tags.join(" ")} ${asset.creator ?? ""}`));
        return wanted.every((word) => [...have].some((w) => w.startsWith(word)));
      });
    },
    async searchWeb(query, media) {
      if (!options.webSearch) throw new AssetError("Searching the web for assets is switched off on this computer.");
      try {
        const { results, dropped } = media === "video" ? await searchCommons(query, fetcher) : await searchOpenverse(query, media, fetcher);
        const found = results.map((result) => {
          const ref = `res-${crypto.createHash("sha256").update(`${result.provider}:${result.providerId}`).digest("hex").slice(0, 12)}`;
          remember(remembered, ref, result, MAX_REMEMBERED);
          return { ref, result };
        });
        options.log.info("assets.searched", { media, results: found.length, dropped });
        return { found, dropped };
      } catch (error) {
        if (error instanceof NetError) throw new AssetError(error.message);
        throw error;
      }
    },
    result: (ref) => remembered.get(ref) ?? null,
    async addFromWeb(ref) {
      const result = remembered.get(ref);
      if (!result) throw new AssetError("That search result is not known any more. Search again and use a ref from the new answer.");
      let bytes: Buffer;
      try {
        bytes = await download(ref, result);
      } catch (error) {
        if (error instanceof NetError) throw new AssetError(error.message);
        throw error;
      }
      const details = (media: Asset["media"], ext: string, mime: string) => ({
        title: result.title,
        media,
        ext,
        mime,
        tags: result.tags,
        source: { kind: "web" as const, provider: result.provider, from: result.from, pageUrl: result.pageUrl, fileUrl: result.fileUrl },
        creator: result.creator,
        licence: result.licence,
        credit: result.licence.needsCredit || result.creator ? creditLine(result.title, result.creator, result.licence, result.pageUrl) : null,
        seconds: result.seconds,
      });
      if (result.media === "video") {
        const video = sniffMedia(bytes);
        if (video?.media !== "video") throw new AssetError("That file is not a video this computer can read, so it was not kept.");
        if (!options.media) throw new AssetError("Stock video has to be converted before Premiere can open it, and that needs FFmpeg.");
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-video-"));
        try {
          const fetchedFile = path.join(dir, `in.${video.ext}`);
          const converted = path.join(dir, "out.mp4");
          fs.writeFileSync(fetchedFile, bytes);
          await options.media.make({ format: "mp4" }, fetchedFile, converted);
          return await store(null, converted, details("video", "mp4", "video/mp4"));
        } catch (error) {
          throw error instanceof Error && !(error instanceof AssetError) ? new AssetError(`The video could not be converted. ${error.message}`) : error;
        } finally {
          fetched.delete(ref);
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
      const kind = sniff(bytes);
      if (!kind || kind.media !== result.media) throw new AssetError(`That file is not ${result.media === "image" ? "a JPEG or PNG picture" : "an MP3 or WAV sound"}, so it was not kept.`);
      return store(bytes, null, details(kind.media, kind.ext, kind.mime));
    },
    async addFile(input) {
      const ext = path.extname(input.name).slice(1).toLowerCase();
      if (!/^[a-z0-9]{1,8}$/.test(ext)) throw new AssetError("That file has no usable file extension, so Premiere would not know what it is.");
      const title = tidy(path.basename(input.name, path.extname(input.name)), 120) || "Untitled";
      return store(null, input.file, {
        title,
        media: input.media,
        ext,
        mime: input.mime,
        tags: [],
        source: { kind: "person", originalName: tidy(input.name, 200) || "file" },
        creator: null,
        licence: UNKNOWN_LICENCE,
        credit: null,
        seconds: null,
        ...(input.cleanedFrom ? { cleanedFrom: input.cleanedFrom } : {}),
      });
    },
    async preview(ref) {
      const asset = assets.get(ref);
      if (asset) return asset.media === "video" ? null : { file: fileOf(asset), mime: asset.mime };
      const result = remembered.get(ref);
      if (!result) return null;
      try {
        if (result.media === "audio") {
          const bytes = await download(ref, result);
          const kind = sniff(bytes);
          return kind?.media === "audio" ? { bytes, mime: kind.mime } : null;
        }
        const cached = thumbs.get(ref);
        if (cached) return cached;
        if (!result.thumbUrl) return null;
        const { bytes } = await fetchAllowed(result.thumbUrl, { fetch: fetcher, maxBytes: MAX_THUMB, timeoutMs: 15_000 });
        const kind = sniff(bytes);
        if (kind?.media !== "image") return null;
        const thumb = { bytes, mime: kind.mime };
        remember(thumbs, ref, thumb, 120);
        return thumb;
      } catch (error) {
        if (error instanceof NetError) return null;
        throw error;
      }
    },
  };
}
