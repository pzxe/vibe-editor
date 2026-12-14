// The only code in the bridge that fetches something from the web for the asset library.
//
// Every address, including every redirect, must be https on a host in the list below. Nothing
// else is contacted: an address on any other host is refused before a connection is made.
import { Buffer } from "node:buffer";

/** Hosts the library may talk to. A leading dot allows that domain's subdomains. */
export const ALLOWED_HOSTS: readonly string[] = [
  "api.openverse.org", // search and thumbnails
  "commons.wikimedia.org", // search for video, small previews
  "cdn.freesound.org", // sounds
  "upload.wikimedia.org", // pictures, sounds and video
  "thumb.wikimedia.org", // small previews of them
  ".staticflickr.com", // pictures
];

export class NetError extends Error {}

export function isAllowed(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  return ALLOWED_HOSTS.some((allowed) => (allowed.startsWith(".") ? host.endsWith(allowed) && host.length > allowed.length : host === allowed));
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Says who is asking, as providers request, without saying anything about the person. */
const USER_AGENT = "VibeEditor/0.3 (open-source video editing assistant)";

export interface FetchOptions {
  fetch: Fetch;
  maxBytes: number;
  timeoutMs?: number;
  accept?: string;
}

/** Fetches one allowed address, following at most three redirects, each checked against the list. */
export async function fetchAllowed(address: string, options: FetchOptions): Promise<{ bytes: Buffer; type: string }> {
  const signal = AbortSignal.timeout(options.timeoutMs ?? 30_000);
  let current = address;
  for (let hop = 0; hop < 4; hop++) {
    if (!isAllowed(current)) throw new NetError("That address is not on the list of hosts Vibe Editor may fetch from.");
    let response: Response;
    try {
      response = await options.fetch(current, { redirect: "manual", signal, headers: { "User-Agent": USER_AGENT, Accept: options.accept ?? "*/*" }, credentials: "omit", referrerPolicy: "no-referrer" });
    } catch {
      throw new NetError("The download did not finish (no connection, or it took too long).");
    }
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get("location");
      await response.body?.cancel().catch(() => {});
      if (!next) throw new NetError("The server sent a redirect to nowhere.");
      current = new URL(next, current).toString();
      continue;
    }
    if (response.status === 429) throw new NetError("The provider says too many requests were made. Try again in a few minutes.");
    if (!response.ok) throw new NetError(`The server answered with an error (${response.status}).`);
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > options.maxBytes) {
      await response.body?.cancel().catch(() => {});
      throw new NetError(`That file is larger than ${Math.round(options.maxBytes / 1e6)} MB.`);
    }
    const chunks: Buffer[] = [];
    let size = 0;
    if (response.body) {
      const reader = response.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > options.maxBytes) {
            await reader.cancel().catch(() => {});
            throw new NetError(`That file is larger than ${Math.round(options.maxBytes / 1e6)} MB.`);
          }
          chunks.push(Buffer.from(value));
        }
      } catch (error) {
        if (error instanceof NetError) throw error;
        throw new NetError("The download did not finish (no connection, or it took too long).");
      }
    }
    return { bytes: Buffer.concat(chunks), type: (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase() };
  }
  throw new NetError("The server redirected too many times.");
}

export interface Sniffed {
  ext: "jpg" | "png" | "mp3" | "wav";
  media: "image" | "audio";
  mime: string;
}

/**
 * What a downloaded file is, judged by its first bytes and nothing else. Only formats Premiere
 * opens are recognised; anything else (a web page, an SVG, a script) comes back as null.
 */
export function sniff(bytes: Buffer): Sniffed | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: "jpg", media: "image", mime: "image/jpeg" };
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: "png", media: "image", mime: "image/png" };
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WAVE") return { ext: "wav", media: "audio", mime: "audio/wav" };
  if (bytes.toString("latin1", 0, 3) === "ID3") return { ext: "mp3", media: "audio", mime: "audio/mpeg" };
  // an MPEG audio frame: eleven set bits, then a layer that is not "reserved"
  if (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0 && (bytes[1]! & 0x06) !== 0) return { ext: "mp3", media: "audio", mime: "audio/mpeg" };
  return null;
}
