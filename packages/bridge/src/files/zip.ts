// Just enough of the ZIP format to write one, and to read the office documents and ZIP files a
// person attaches. Nothing is ever unpacked to disk: entries are read into memory, with limits,
// so neither a hostile name ("../../x") nor a "bomb" that swells to gigabytes can do harm.
import zlib from "node:zlib";

export interface Entry {
  name: string;
  data: Buffer;
}

/** Writes a ZIP file. Names are stored as UTF-8. */
export function writeZip(entries: Entry[]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const title = Buffer.from(name.replaceAll("\\", "/"), "utf8");
    const packed = zlib.deflateRawSync(data);
    // version 2.0, UTF-8 names, deflate, 1 January 1980 (so the same content gives the same file)
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(0x0800, 2);
    shared.writeUInt16LE(8, 4);
    shared.writeUInt16LE(0, 6);
    shared.writeUInt16LE(0x21, 8);
    shared.writeUInt32LE(zlib.crc32(data), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(data.length, 18);
    shared.writeUInt16LE(title.length, 22);
    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), shared, title, packed]);
    const central = Buffer.alloc(16);
    central.writeUInt32LE(offset, 12);
    directory.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), shared, central.subarray(2), title]));
    parts.push(local);
    offset += local.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, list, end]);
}

export interface ZipReader {
  names: string[];
  /** The content of one entry, or null when there is none by that name, it is encrypted, or it is larger than `max`. */
  read(name: string, max?: number): Buffer | null;
}

/** Reads the list of contents. Null when this is not a ZIP file (or one this cannot read). */
export function readZip(bytes: Buffer): ZipReader | null {
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_558); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const entries = new Map<string, { method: number; flags: number; packed: number; size: number; at: number }>();
  let at = bytes.readUInt32LE(end + 16);
  const count = Math.min(bytes.readUInt16LE(end + 10), 20_000);
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== 0x02014b50) return null;
    const nameLength = bytes.readUInt16LE(at + 28);
    entries.set(bytes.toString("utf8", at + 46, at + 46 + nameLength), {
      flags: bytes.readUInt16LE(at + 8),
      method: bytes.readUInt16LE(at + 10),
      packed: bytes.readUInt32LE(at + 20),
      size: bytes.readUInt32LE(at + 24),
      at: bytes.readUInt32LE(at + 42),
    });
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return {
    names: [...entries.keys()],
    read(name, max = 20_000_000) {
      const entry = entries.get(name);
      if (!entry || entry.flags & 1 || entry.size > max || entry.at + 30 > bytes.length) return null;
      const start = entry.at + 30 + bytes.readUInt16LE(entry.at + 26) + bytes.readUInt16LE(entry.at + 28);
      const packed = bytes.subarray(start, start + entry.packed);
      try {
        // The limit holds even when the file lies about its size.
        return entry.method === 0 ? Buffer.from(packed) : entry.method === 8 ? zlib.inflateRawSync(packed, { maxOutputLength: max }) : null;
      } catch {
        return null;
      }
    },
  };
}
