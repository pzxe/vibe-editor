// Openverse (openverse.org): a search over openly licensed pictures and sounds, run by the
// WordPress project. Its public API needs no account for light use (it limits anonymous
// callers by rate), and every result carries its licence, author and source page.
import { z } from "zod";
import { ACCEPTED_LICENCES, parseLicence } from "../licence.ts";
import type { Licence } from "../licence.ts";
import { fetchAllowed, isAllowed, NetError } from "../net.ts";
import type { Fetch } from "../net.ts";

export interface WebResult {
  provider: "openverse" | "commons";
  providerId: string;
  media: "image" | "audio" | "video";
  title: string;
  creator: string | null;
  licence: Licence;
  /** the page about the file on the site it came from */
  pageUrl: string | null;
  fileUrl: string;
  thumbUrl: string | null;
  /** the collection it came from, such as "freesound" or "flickr" */
  from: string;
  seconds: number | null;
  width: number | null;
  height: number | null;
  tags: string[];
}

const text = z.string().nullish();
const Item = z.object({
  id: z.string().min(1).max(64),
  title: text,
  creator: text,
  url: text,
  thumbnail: text,
  foreign_landing_url: text,
  license: text,
  license_version: text,
  source: text,
  filetype: text,
  mature: z.boolean().nullish(),
  duration: z.number().nullish(),
  width: z.number().nullish(),
  height: z.number().nullish(),
  tags: z.array(z.object({ name: text })).nullish(),
});
const Page = z.object({ results: z.array(z.unknown()) });

/** Text from the web, made safe to show: one line, no control characters, a sensible length. */
export const tidy = (value: string | null | undefined, max: number): string =>
  (value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[\x00-\x1f\x7f\u{2028}\u{2029}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const webPage = (value: string | null | undefined): string | null => {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" && !url.username && !url.password ? url.toString().slice(0, 500) : null;
  } catch {
    return null;
  }
};

const OPENS_IN_PREMIERE: Record<"image" | "audio", Set<string>> = { image: new Set(["jpg", "jpeg", "png"]), audio: new Set(["mp3", "wav"]) };

/** Reads one page of answers. `dropped` counts results left out: wrong licence, wrong host, wrong format, or flagged as mature. */
export function readResults(body: unknown, media: "image" | "audio"): { results: WebResult[]; dropped: number } {
  const page = Page.safeParse(body);
  if (!page.success) throw new NetError("The provider sent an answer Vibe Editor does not understand.");
  const results: WebResult[] = [];
  let dropped = 0;
  for (const raw of page.data.results) {
    const parsed = Item.safeParse(raw);
    const item = parsed.success ? parsed.data : null;
    const licence = item ? parseLicence(item.license, item.license_version) : null;
    const type = item?.filetype?.toLowerCase() ?? null;
    if (!item || !licence || item.mature === true || !item.url || !isAllowed(item.url) || (type !== null && !OPENS_IN_PREMIERE[media].has(type))) {
      dropped++;
      continue;
    }
    results.push({
      provider: "openverse",
      providerId: item.id,
      media,
      title: tidy(item.title, 120) || "Untitled",
      creator: tidy(item.creator, 80) || null,
      licence,
      pageUrl: webPage(item.foreign_landing_url),
      fileUrl: item.url,
      thumbUrl: media === "image" ? smallPicture(item.url, item.thumbnail ?? null) : item.thumbnail && isAllowed(item.thumbnail) ? item.thumbnail : null,
      from: tidy(item.source, 40) || "openverse",
      seconds: media === "audio" && item.duration != null && item.duration > 0 ? Math.round(item.duration) / 1000 : null,
      width: item.width ?? null,
      height: item.height ?? null,
      tags: (item.tags ?? []).map((tag) => tidy(tag.name, 30).toLowerCase()).filter(Boolean).slice(0, 8),
    });
  }
  return { results, dropped };
}

/** Openverse often cannot make the small preview of a Wikimedia picture (seen 2026-12-13), so Wikimedia is asked for it itself. */
function smallPicture(file: string, thumbnail: string | null): string | null {
  const commons = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(?:[0-9a-f]\/[0-9a-f]{2}\/)([^/?#]+)/.exec(file);
  if (commons) return `https://commons.wikimedia.org/wiki/Special:FilePath/${commons[1]}?width=500`;
  return thumbnail && isAllowed(thumbnail) ? thumbnail : null;
}

export async function searchOpenverse(query: string, media: "image" | "audio", fetch: Fetch): Promise<{ results: WebResult[]; dropped: number }> {
  const url = new URL(`https://api.openverse.org/v1/${media === "image" ? "images" : "audio"}/`);
  url.searchParams.set("q", query);
  url.searchParams.set("page_size", "20");
  url.searchParams.set("license", ACCEPTED_LICENCES.join(","));
  url.searchParams.set("mature", "false");
  const { bytes } = await fetchAllowed(url.toString(), { fetch, maxBytes: 2_000_000, timeoutMs: 20_000, accept: "application/json" });
  let body: unknown;
  try {
    body = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new NetError("The provider sent an answer Vibe Editor does not understand.");
  }
  return readResults(body, media);
}
