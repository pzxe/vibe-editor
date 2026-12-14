// Fetches one file whose exact size and fingerprint are known beforehand, and opens archives.
// Anything else that arrives is an error, and the caller throws it away.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import type { Logger } from "../logger.ts";

const NO_CONNECTION = "The download did not arrive. Check the internet connection and try again.";
const WRONG_FILE = "A downloaded file was not the expected one, so it was thrown away. Nothing was installed.";

/** A failure with a message meant for the person. */
export class DownloadError extends Error {}

export interface KnownFile {
  name: string;
  url: string;
  bytes: number;
  sha256?: string | undefined;
  sha512?: string | undefined;
}

export interface DownloadOptions {
  signal: AbortSignal;
  onBytes(n: number): void;
  log: Logger;
  fetch: typeof fetch;
}

export async function download(file: KnownFile, to: string, { signal, onBytes, log, fetch: get }: DownloadOptions): Promise<void> {
  if (!file.url.startsWith("https://")) throw new DownloadError(WRONG_FILE);
  const hash = crypto.createHash(file.sha512 ? "sha512" : "sha256");
  const out = fs.createWriteStream(to);
  let size = 0;
  try {
    const response = await get(file.url, { signal, redirect: "follow" }).catch((error: unknown) => {
      log.warn("download.unreachable", { file: file.name, error: error as Error });
      throw new DownloadError(NO_CONNECTION);
    });
    if (!response.ok || !response.body) throw new DownloadError(NO_CONNECTION);
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read().catch(() => {
        throw new DownloadError(NO_CONNECTION);
      });
      if (done) break;
      size += value.length;
      if (size > file.bytes) throw new DownloadError(WRONG_FILE);
      hash.update(value);
      if (!out.write(value)) await once(out, "drain");
      onBytes(value.length);
    }
  } finally {
    out.end();
    await once(out, "close");
  }
  if (size !== file.bytes || hash.digest("hex") !== (file.sha512 ?? file.sha256)) {
    log.warn("download.wrong_file", { file: file.name, size });
    throw new DownloadError(WRONG_FILE);
  }
}

const system = (program: string) => path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", program);

/** Windows comes with tar, which also opens zip files (and wheels and signed panels, which are zips). It refuses names that lead out of the folder. */
export const unpack = (archive: string, to: string, strip: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    fs.mkdirSync(to, { recursive: true });
    const tar = process.platform === "win32" ? system("tar.exe") : "tar";
    execFile(tar, ["-x", "-f", archive, "-C", to, ...(strip > 0 ? ["--strip-components", String(strip)] : [])], { windowsHide: true, signal }, (error) => (error ? reject(error) : resolve()));
  });

/** Takes the files out of a Windows installer package without installing it (an "administrative install", which changes nothing else). */
export const unpackMsi = (archive: string, to: string, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    fs.mkdirSync(to, { recursive: true });
    execFile(system("msiexec.exe"), ["/a", `"${archive}"`, "/qn", `TARGETDIR="${to}"`], { windowsHide: true, signal, windowsVerbatimArguments: true }, (error) => (error ? reject(error) : resolve()));
  });
