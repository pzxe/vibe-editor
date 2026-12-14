// Files the person attaches to a chat message.
//
// A copy is kept in the bridge's data folder for as long as the conversation lasts: the folder
// is emptied when the bridge starts and when the chat is cleared. The original file is never
// touched, and the name the person's file had is kept only as a label, never used as a path.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import type { Readable } from "node:stream";
import { MAX_ATTACHMENT_BYTES } from "@vibe/protocol";
import type { Attachment } from "@vibe/protocol";

const MAX_FILES = 100;

const TEXT_EXTENSIONS = new Set(["txt", "md", "srt", "vtt", "csv", "tsv", "json", "xml", "log", "ass", "edl", "yaml", "yml"]);
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "mkv", "webm", "avi", "m4v", "mxf", "mpg", "mpeg", "wmv"]);
const AUDIO_EXTENSIONS = new Set(["wav", "mp3", "m4a", "aac", "flac", "ogg", "aif", "aiff", "wma"]);

export class AttachmentError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const extensionOf = (name: string) => {
  const ext = path.extname(name).slice(1).toLowerCase();
  return /^[a-z0-9]{1,8}$/.test(ext) ? ext : "";
};

/** What the file is, judged by its extension first (browsers often send no type) and its declared type second. */
export function kindOf(name: string, mime: string): Attachment["kind"] {
  const ext = extensionOf(name);
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (VIDEO_EXTENSIONS.has(ext)) return "video";
  if (AUDIO_EXTENSIONS.has(ext)) return "audio";
  if (TEXT_EXTENSIONS.has(ext)) return "text";
  if (mime.startsWith("image/") && mime !== "image/svg+xml") return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("text/") && mime !== "text/html") return "text";
  return "other";
}

export class AttachmentStore {
  private readonly dir: string;
  private readonly known = new Map<string, { attachment: Attachment; file: string }>();
  private readonly limit: number;

  constructor(dataDir: string, limit = MAX_ATTACHMENT_BYTES) {
    this.dir = path.join(dataDir, "attachments");
    this.limit = limit;
    this.clear();
  }

  /** Removes every stored copy. */
  clear(): void {
    this.known.clear();
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
  }

  /** Stores an upload. The body is written as it arrives and refused once it passes the size limit. */
  async save(rawName: string, rawMime: string, body: Readable): Promise<Attachment> {
    if (this.known.size >= MAX_FILES) throw new AttachmentError(409, "Too many attachments in this conversation. Start a new chat to attach more.");
    const name = path.basename(rawName.replace(/[\u0000-\u001f]/g, "").replace(/\\/g, "/")).slice(0, 260) || "file";
    const mime = /^[\w.+-]+\/[\w.+-]+$/.test(rawMime) ? rawMime.toLowerCase().slice(0, 127) : "application/octet-stream";
    const id = `att-${crypto.randomUUID().slice(0, 8)}`;
    const ext = extensionOf(name);
    const file = path.join(this.dir, ext ? `${id}.${ext}` : id);
    let size = 0;
    const limit = this.limit;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        done(size > limit ? new AttachmentError(413, `That file is larger than ${Math.round(limit / (1024 * 1024))} MB.`) : null, chunk);
      },
    });
    try {
      await pipeline(body, meter, fs.createWriteStream(file, { flags: "wx" }));
    } catch (error) {
      fs.rmSync(file, { force: true });
      throw error instanceof AttachmentError ? error : new AttachmentError(400, "The upload did not finish.");
    }
    if (size === 0) {
      fs.rmSync(file, { force: true });
      throw new AttachmentError(400, "That file is empty.");
    }
    const attachment: Attachment = { id, name, mime, size, kind: kindOf(name, mime) };
    this.known.set(id, { attachment, file });
    return attachment;
  }

  get(id: string): Attachment | null {
    return this.known.get(id)?.attachment ?? null;
  }

  /** The attachment added last whose name fits. */
  newest(name: RegExp): Attachment | null {
    return [...this.known.values()].map((one) => one.attachment).filter((attachment) => name.test(attachment.name)).at(-1) ?? null;
  }

  /** Where the stored copy is. Only ever a path this store created. */
  file(id: string): string | null {
    return this.known.get(id)?.file ?? null;
  }
}
