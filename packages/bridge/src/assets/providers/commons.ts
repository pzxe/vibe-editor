// Wikimedia Commons (commons.wikimedia.org): freely licensed video. Openverse has no video, so
// footage comes from here. The public API needs no account. Commons video is WebM or Ogg, which
// Premiere does not open, so the library turns a fetched one into MP4 (see library.ts).
import { z } from "zod";
import { parseLicence } from "../licence.ts";
import { fetchAllowed, isAllowed, NetError } from "../net.ts";
import type { Fetch } from "../net.ts";
import { tidy } from "./openverse.ts";
import type { WebResult } from "./openverse.ts";

const value = z.object({ value: z.unknown() }).optional();
const Info = z.object({
  url: z.string(),
  descriptionurl: z.string().optional(),
  mime: z.string(),
  size: z.number(),
  duration: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  thumburl: z.string().optional(),
  extmetadata: z.object({ License: value, LicenseShortName: value, Artist: value, ObjectName: value }).partial().optional(),
  derivatives: z.array(z.object({ src: z.string(), type: z.string().optional(), width: z.number().optional(), height: z.number().optional() })).optional(),
});
const Page = z.object({ pageid: z.number(), title: z.string(), index: z.number().optional(), videoinfo: z.array(Info).min(1) });
const Answer = z.object({ query: z.object({ pages: z.array(z.unknown()) }).optional() });

/** Commons writes licences as "cc-by-sa-4.0", "cc0" or "pd". */
function licenceOf(code: string) {
  const text = code.trim().toLowerCase();
  if (text === "cc0" || text.startsWith("cc-zero")) return parseLicence("cc0", null);
  if (text === "pd" || text.startsWith("pd-") || text === "public domain") return parseLicence("pdm", null);
  // Exactly these: an ending such as "-nc" or a country means other terms.
  const parts = /^cc-(by|by-sa)-([1-4]\.[05])$/.exec(text);
  return parts ? parseLicence(parts[1], parts[2]) : null;
}

export function readCommons(body: unknown): { results: WebResult[]; dropped: number } {
  const answer = Answer.safeParse(body);
  if (!answer.success) throw new NetError("The provider sent an answer Vibe Editor does not understand.");
  const pages = (answer.data.query?.pages ?? []).map((raw) => Page.safeParse(raw));
  const results: WebResult[] = [];
  let dropped = 0;
  for (const page of pages.flatMap((parsed) => (parsed.success ? [parsed.data] : (dropped++, []))).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))) {
    const info = page.videoinfo[0]!;
    const meta = info.extmetadata ?? {};
    const licence = licenceOf(String(meta.License?.value ?? ""));
    // The largest copy that is at most Full HD: the original may be many gigabytes.
    const copies = (info.derivatives ?? []).filter((copy) => /webm/.test(copy.type ?? copy.src) && isAllowed(copy.src) && Math.min(copy.width ?? 0, copy.height ?? 0) <= 1080 && (copy.width ?? 0) > 0).sort((a, b) => b.width! * b.height! - a.width! * a.height!);
    const best = copies[0] ?? (info.size <= 150_000_000 && isAllowed(info.url) ? { src: info.url, width: info.width, height: info.height } : null);
    if (!licence || !best || !info.mime.startsWith("video/")) {
      dropped++;
      continue;
    }
    results.push({
      provider: "commons",
      providerId: String(page.pageid),
      media: "video",
      title: tidy(String(meta.ObjectName?.value ?? page.title.replace(/^File:/, "").replace(/\.\w+$/, "")), 120) || "Untitled",
      creator: tidy(String(meta.Artist?.value ?? ""), 80) || null,
      licence,
      pageUrl: info.descriptionurl?.startsWith("https://commons.wikimedia.org/") ? info.descriptionurl.slice(0, 500) : null,
      fileUrl: best.src,
      thumbUrl: info.thumburl && isAllowed(info.thumburl) ? info.thumburl : null,
      from: "wikimedia commons",
      seconds: info.duration && info.duration > 0 ? Math.round(info.duration * 1000) / 1000 : null,
      width: best.width ?? null,
      height: best.height ?? null,
      tags: [],
    });
  }
  return { results, dropped };
}

export async function searchCommons(query: string, fetch: Fetch): Promise<{ results: WebResult[]; dropped: number }> {
  const url = new URL("https://commons.wikimedia.org/w/api.php");
  const ask = { action: "query", format: "json", formatversion: "2", generator: "search", gsrsearch: `filetype:video ${query}`, gsrnamespace: "6", gsrlimit: "20", prop: "videoinfo", viprop: "url|size|mime|extmetadata|derivatives", viurlwidth: "480", viextmetadatafilter: "License|LicenseShortName|Artist|ObjectName" };
  for (const [name, text] of Object.entries(ask)) url.searchParams.set(name, text);
  const { bytes } = await fetchAllowed(url.toString(), { fetch, maxBytes: 4_000_000, timeoutMs: 20_000, accept: "application/json" });
  let body: unknown;
  try {
    body = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new NetError("The provider sent an answer Vibe Editor does not understand.");
  }
  return readCommons(body);
}
