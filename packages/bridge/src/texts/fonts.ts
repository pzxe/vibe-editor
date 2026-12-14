// Which fonts this computer has, under the names Premiere's texts use (the PostScript name).
// Read from the font files themselves, because Windows lists fonts only under other names.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface Font {
  /** what a text in Premiere is given */
  postscript: string;
  /** what people call it, for example "Segoe UI Bold" */
  name: string;
  family: string;
  arabic: boolean;
}

const u16 = (b: Buffer, at: number) => (at + 2 <= b.length ? b.readUInt16BE(at) : 0);
const u32 = (b: Buffer, at: number) => (at + 4 <= b.length ? b.readUInt32BE(at) : 0);

function read(handle: number, at: number, length: number): Buffer {
  const buffer = Buffer.alloc(length);
  return buffer.subarray(0, fs.readSync(handle, buffer, 0, length, at));
}

/** The fonts in one file (a collection holds several). A file that is not a font gives none. */
export function fontsIn(file: string): Font[] {
  const handle = fs.openSync(file, "r");
  try {
    const head = read(handle, 0, 12);
    const starts = head.toString("latin1", 0, 4) === "ttcf" ? Array.from({ length: Math.min(u32(head, 8), 64) }, (_, i) => u32(read(handle, 12 + i * 4, 4), 0)) : [0];
    return starts.flatMap((start) => {
      const count = Math.min(u16(read(handle, start + 4, 2), 0), 100);
      const list = read(handle, start + 12, count * 16);
      const table = (tag: string, max: number): Buffer | null => {
        for (let i = 0; i < count; i++) if (list.toString("latin1", i * 16, i * 16 + 4) === tag) return read(handle, u32(list, i * 16 + 8), Math.min(u32(list, i * 16 + 12), max));
        return null;
      };
      const names = table("name", 300_000);
      if (!names) return [];
      const found: Record<number, string> = {};
      const texts = u16(names, 4);
      for (let i = 0; i < u16(names, 2); i++) {
        const at = 6 + i * 12;
        const [platform, language, id, length, offset] = [u16(names, at), u16(names, at + 4), u16(names, at + 6), u16(names, at + 8), u16(names, at + 10)];
        if (platform !== 3 || ![1, 4, 6, 16].includes(id)) continue;
        // English where there is one; otherwise whatever comes first.
        if (language !== 0x409 && found[id] !== undefined) continue;
        found[id] = Buffer.from(names.subarray(texts + offset, texts + offset + (length & ~1))).swap16().toString("utf16le");
      }
      const postscript = found[6];
      if (!postscript || !/^[\x21-\x7e]{1,100}$/.test(postscript)) return [];
      const os2 = table("OS/2", 64);
      return [{ postscript, name: found[4] ?? postscript, family: found[16] ?? found[1] ?? postscript, arabic: os2 !== null && os2.length >= 46 && (u32(os2, 42) & (1 << 13)) !== 0 }];
    });
  } catch {
    return [];
  } finally {
    fs.closeSync(handle);
  }
}

const FOLDERS = [path.join(process.env.SystemRoot ?? "C:\\Windows", "Fonts"), path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "Microsoft", "Windows", "Fonts")];

export interface Fonts {
  list(): Font[];
  /** By PostScript name, full name or family (then its plainest face). */
  find(name: string): Font | null;
}

const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export function createFonts(folders = FOLDERS): Fonts {
  let known: Font[] | null = null;
  const list = () => {
    if (known) return known;
    const all = new Map<string, Font>();
    for (const folder of folders) {
      let files: string[] = [];
      try {
        files = fs.readdirSync(folder);
      } catch {
        continue;
      }
      for (const file of files) {
        if (!/\.(ttf|otf|ttc)$/i.test(file)) continue;
        try {
          for (const font of fontsIn(path.join(folder, file))) all.set(font.postscript, font);
        } catch {
          /* cannot be opened: not a font we can offer */
        }
      }
    }
    known = [...all.values()].sort((a, b) => a.name.localeCompare(b.name));
    return known;
  };
  return {
    list,
    find(name) {
      const wanted = plain(name);
      const exact = list().find((font) => plain(font.postscript) === wanted || plain(font.name) === wanted);
      if (exact) return exact;
      const faces = list().filter((font) => plain(font.family) === wanted);
      return faces.find((font) => /regular|^[^-]*$/i.test(font.postscript)) ?? faces[0] ?? null;
    },
  };
}
