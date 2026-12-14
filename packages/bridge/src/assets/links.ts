// Opening a link the person wrote in the chat: a page is read as text, a picture, sound or video
// is fetched to a file.
//
// This is the only place that contacts an address nobody listed beforehand, so it is strict:
//   - only a link found in the person's own messages (checked by the caller, see findLinks);
//   - https only, standard port, no name or password in it;
//   - every address is resolved here and must be a public one, for each redirect again, and the
//     connection goes to the very address that was checked. So a link cannot reach a router, a
//     printer or another program on this computer;
//   - nothing about the person is sent: no cookies, no referrer.
import { Buffer } from "node:buffer";
import dns from "node:dns";
import fs from "node:fs";
import https from "node:https";
import type { IncomingMessage } from "node:http";
import net from "node:net";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";

export class LinkError extends Error {}

/** The links in what the person wrote. */
export function findLinks(messages: string[]): string[] {
  const out = new Set<string>();
  for (const message of messages) {
    for (const [found] of message.matchAll(/https:\/\/[^\s<>"'`]+/gi)) {
      try {
        out.add(new URL(found.replace(/[.,;:!?)\]}،؛؟»]+$/u, "")).toString());
      } catch {
        /* not a link after all */
      }
    }
  }
  return [...out];
}

const blocked = new net.BlockList();
for (const [address, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const) blocked.addSubnet(address, bits, "ipv4");
const publicSix = new net.BlockList();
publicSix.addSubnet("2000::", 3, "ipv6");
// Inside that range: 6to4 and NAT64-like ranges can carry a private IPv4 address.
for (const [address, bits] of [["2001::", 23], ["2002::", 16], ["2001:db8::", 32]] as const) blocked.addSubnet(address, bits, "ipv6");

/** Whether an address belongs to the public internet, and not to this computer or its network. */
export function isPublic(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) return publicSix.check(address, "ipv6") && !blocked.check(address, "ipv6");
  return false;
}

type Lookup = (host: string) => Promise<Array<{ address: string; family: number }>>;
const realLookup: Lookup = (host) => dns.promises.lookup(host, { all: true });

export function checkLink(address: string): URL {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new LinkError("That is not a link.");
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) throw new LinkError("Only ordinary https links can be opened.");
  return url;
}

function request(url: URL, target: { address: string; family: number }, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        signal,
        agent: false,
        headers: { "User-Agent": "VibeEditor (open-source video editing assistant)", Accept: "*/*" },
        // The address that was checked, not a second answer from the name server.
        lookup: (_host, options, done) => {
          if ((options as { all?: boolean }).all) (done as unknown as (e: null, list: unknown[]) => void)(null, [target]);
          else done(null, target.address, target.family);
        },
      },
      resolve,
    );
    req.on("error", () => reject(new LinkError("The link could not be opened (no connection, or it took too long).")));
  });
}

export interface Opened {
  /** where it ended up after redirects */
  url: string;
  type: string;
  size: number;
}

/** Fetches a link into `outFile`. */
export async function fetchLink(address: string, outFile: string, options: { maxBytes: number; timeoutMs?: number; lookup?: Lookup }): Promise<Opened> {
  const signal = AbortSignal.timeout(options.timeoutMs ?? 300_000);
  let url = checkLink(address);
  for (let hop = 0; hop < 6; hop++) {
    let found: Array<{ address: string; family: number }>;
    try {
      const host = url.hostname.replace(/^\[|\]$/g, "");
      found = net.isIP(host) ? [{ address: host, family: net.isIP(host) }] : await (options.lookup ?? realLookup)(host);
    } catch {
      throw new LinkError("There is no website at that address.");
    }
    if (found.length === 0 || found.some((one) => !isPublic(one.address))) throw new LinkError("That link leads to this computer or its own network, so it was not opened.");
    const response = await request(url, found[0]!, signal);
    const status = response.statusCode ?? 0;
    if (status >= 300 && status < 400 && response.headers.location) {
      response.resume();
      url = checkLink(new URL(response.headers.location, url).toString());
      continue;
    }
    if (status !== 200) {
      response.resume();
      throw new LinkError(status === 401 || status === 403 ? "The website does not allow this link to be opened from here." : `The website answered with an error (${status}).`);
    }
    let size = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        done(size > options.maxBytes ? new LinkError(`It is larger than ${Math.round(options.maxBytes / 1e6)} MB.`) : null, chunk);
      },
    });
    try {
      await pipeline(response, meter, fs.createWriteStream(outFile));
    } catch (error) {
      fs.rmSync(outFile, { force: true });
      throw error instanceof LinkError ? error : new LinkError("The download did not finish.");
    }
    return { url: url.toString(), type: (response.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase(), size };
  }
  throw new LinkError("The link redirected too many times.");
}

/** The words on a web page, without its scripts, styles and tags. */
export function pageText(html: string): { title: string; text: string } {
  const decode = (text: string) => text.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#(x?)([0-9a-f]{1,6});/gi, (_, hex: string, code: string) => String.fromCodePoint(Math.min(0x10ffff, parseInt(code, hex ? 16 : 10) || 32))).replace(/&amp;/g, "&");
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  const text = decode(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/tr|\/section|\/article)\b[^>]*>/gi, "\n")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/ ?\n[\s]*/g, "\n")
    .trim();
  return { title, text };
}

/** What a fetched file is, by its first bytes. Null when it is none of the kinds that can be used in a video. */
export function sniffMedia(bytes: Buffer): { ext: string; media: "image" | "audio" | "video" } | null {
  const ascii = (from: number, to: number) => bytes.toString("latin1", from, to);
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: "jpg", media: "image" };
  if (ascii(1, 4) === "PNG" && bytes[0] === 0x89) return { ext: "png", media: "image" };
  if (ascii(0, 4) === "GIF8") return { ext: "gif", media: "image" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { ext: "webp", media: "image" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return { ext: "wav", media: "audio" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "AVI ") return { ext: "avi", media: "video" };
  if (ascii(0, 4) === "fLaC") return { ext: "flac", media: "audio" };
  if (ascii(0, 4) === "OggS") return { ext: "ogg", media: "audio" };
  if (ascii(4, 8) === "ftyp") return ascii(8, 11) === "M4A" ? { ext: "m4a", media: "audio" } : { ext: ascii(8, 10) === "qt" ? "mov" : "mp4", media: "video" };
  if (bytes.readUInt32BE(0) === 0x1a45dfa3) return { ext: bytes.subarray(0, 64).includes("webm") ? "webm" : "mkv", media: "video" };
  if (ascii(0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0 && (bytes[1]! & 0x06) !== 0)) return { ext: "mp3", media: "audio" };
  return null;
}
