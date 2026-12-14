// Subtitle files and YouTube chapters: plain text worked out from times and words.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface Line {
  text: string;
  from: number;
  to: number;
}
export type SubtitleFormat = "srt" | "vtt" | "txt";

function stamp(seconds: number, separator: string): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return `${two(ms / 3_600_000)}:${two((ms / 60_000) % 60)}:${two((ms / 1000) % 60)}${separator}${String(ms % 1000).padStart(3, "0")}`;
}

export function subtitles(lines: Line[], format: SubtitleFormat): string {
  // A subtitle that contains a blank line or an arrow would be read as two.
  const clean = lines.map((line) => ({ ...line, text: line.text.replace(/\s+/g, " ").replaceAll("-->", "→").trim() })).filter((line) => line.text !== "");
  if (format === "txt") return `${clean.map((line) => line.text).join("\r\n")}\r\n`;
  if (format === "vtt") {
    const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    return `WEBVTT\n\n${clean.map((line) => `${stamp(line.from, ".")} --> ${stamp(line.to, ".")}\n${escape(line.text)}\n`).join("\n")}`;
  }
  return clean.map((line, i) => `${i + 1}\r\n${stamp(line.from, ",")} --> ${stamp(line.to, ",")}\r\n${line.text}\r\n`).join("\r\n");
}

/** Reads an SRT or VTT file, whoever made it. Styling is dropped; what is not a subtitle is skipped. */
export function readSubtitles(text: string): Line[] {
  const seconds = (stamp: string) => stamp.replace(",", ".").split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n(?:[ \t]*\r?\n)+/)
    .flatMap((block): Line[] => {
      const lines = block.split(/\r?\n/);
      const at = lines.findIndex((line) => line.includes("-->"));
      const times = /((?:\d+:)?\d+:\d+[.,]\d+)\s*-->\s*((?:\d+:)?\d+:\d+[.,]\d+)/.exec(lines[at] ?? "");
      const said = lines.slice(at + 1).join(" ").replace(/<[^>]*>|\{\\[^}]*\}/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&").replace(/\s+/g, " ").trim();
      return times && said !== "" && seconds(times[2]!) > seconds(times[1]!) ? [{ from: seconds(times[1]!), to: seconds(times[2]!), text: said }] : [];
    })
    .sort((a, b) => a.from - b.from);
}

const KINDS: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska", avi: "video/x-msvideo",
  mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", flac: "audio/flac", ogg: "audio/ogg", aif: "audio/aiff",
  ...Object.fromEntries(["txt", "md", "csv", "tsv", "json", "xml", "yaml", "html", "css", "srt", "vtt", "ass", "lrc", "edl", "cube", "ics", "log"].map((ext) => [ext, "text/plain"])),
};

/** Files Vibe Editor made for the person to use elsewhere: `<dataDir>/exports`. Nothing there is ever replaced. */
export class Exports {
  readonly dir: string;
  constructor(dataDir: string) {
    this.dir = path.join(dataDir, "exports");
  }
  /** Writes a new file and returns its name. The same text under the same name is not written twice. */
  write(title: string, ext: string, text: string | Buffer): string {
    return this.create(title, ext, text, true);
  }
  /** A new name with an empty file behind it, for a program to write into. */
  reserve(title: string, ext: string): string {
    return this.create(title, ext, "", false);
  }
  /** Takes back a reserved name that was not used. Only an empty or unfinished file made by `reserve`. */
  discard(name: string): void {
    fs.rmSync(this.path(name), { force: true });
  }
  /** Copies a file in under a new name. */
  take(from: string, title: string, ext: string): string {
    const name = this.reserve(title, ext);
    fs.copyFileSync(from, this.path(name));
    return name;
  }
  /** Where a file by that name is, or will be. Throws for a name that would leave the folder. */
  path(name: string): string {
    const file = path.join(this.dir, name);
    if (path.basename(name) !== name || path.dirname(path.resolve(file)) !== path.resolve(this.dir)) throw new Error("Not a file name.");
    return file;
  }
  about(name: string): { size: number; mime: string; media: "image" | "video" | "audio" | "text" | "other" } | null {
    const file = this.file(name);
    if (!file) return null;
    const mime = KINDS[path.extname(name).slice(1).toLowerCase()] ?? "application/octet-stream";
    const kind = mime.split("/")[0]!;
    return { size: fs.statSync(file).size, mime, media: mime === "image/svg+xml" ? "text" : kind === "image" || kind === "video" || kind === "audio" || kind === "text" ? kind : "other" };
  }
  private create(title: string, ext: string, text: string | Buffer, reuse: boolean): string {
    if (!/^[a-z0-9]{1,8}$/.test(ext)) throw new Error("Not a file ending.");
    fs.mkdirSync(this.dir, { recursive: true });
    // CON, NUL, COM1 and the like are devices to Windows, not names.
    const base = title.normalize("NFC").replace(/[^\p{L}\p{M}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim().replace(/^(con|prn|aux|nul|com\d|lpt\d)$/i, "file $1") || "Vibe Editor";
    for (let n = 1; ; n++) {
      const name = `${base}${n === 1 ? "" : ` ${n}`}.${ext}`;
      const file = path.join(this.dir, name);
      try {
        fs.writeFileSync(file, text, { flag: "wx" });
        return name;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const digest = (bytes: Buffer | string) => crypto.createHash("sha256").update(bytes).digest("hex");
        if (reuse && digest(fs.readFileSync(file)) === digest(text)) return name;
      }
    }
  }
  /** Where an exported file is, or null when there is none by that name. Only ever a path inside the folder. */
  file(name: string): string | null {
    const file = path.join(this.dir, name);
    if (path.basename(name) !== name || path.dirname(path.resolve(file)) !== path.resolve(this.dir)) return null;
    return fs.statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
  }
}

// ---------- YouTube chapters ----------

export interface Chapter {
  at: number;
  title: string;
}

/** The chapter list as YouTube reads it from a description, or what stops YouTube from showing it. */
export function chapterList(chapters: Chapter[], duration: number): { text: string } | { problems: string[] } {
  const sorted = [...chapters].sort((a, b) => a.at - b.at).map((chapter) => ({ at: Math.floor(chapter.at), title: chapter.title.replace(/\s+/g, " ").trim() }));
  const problems: string[] = [];
  if (sorted.length < 3) problems.push("YouTube needs at least three chapters.");
  if (sorted[0] && sorted[0].at !== 0) problems.push("The first chapter has to start at 0:00.");
  sorted.forEach((chapter, i) => {
    const end = sorted[i + 1]?.at ?? duration;
    if (end - chapter.at < 10) problems.push(`"${chapter.title}" would last ${Math.max(0, Math.round(end - chapter.at))} seconds; every chapter needs at least 10.`);
    if (chapter.at >= duration) problems.push(`"${chapter.title}" starts after the end of the sequence.`);
  });
  if (problems.length > 0) return { problems };
  const long = duration >= 3600;
  const clock = (s: number) => (long ? `${Math.floor(s / 3600)}:${String(Math.floor((s / 60) % 60)).padStart(2, "0")}` : String(Math.floor(s / 60))) + `:${String(s % 60).padStart(2, "0")}`;
  return { text: sorted.map((chapter) => `${clock(chapter.at)} ${chapter.title}`).join("\n") };
}
