// The key programs of this Windows account connect with, client tokens, and request-origin checks.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Role } from "@vibe/protocol";

const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

interface TokenRecord {
  id: string;
  role: Role;
  name: string;
  hash: string;
  createdAt: string;
}

/** Stores only hashes of client tokens. A leaked tokens.json does not leak usable tokens. */
export class TokenStore {
  private readonly file: string;
  private records: TokenRecord[] = [];

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "tokens.json");
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (Array.isArray(parsed)) this.records = parsed as TokenRecord[];
    } catch {
      this.records = [];
    }
  }

  issue(role: Role, name: string): string {
    const token = crypto.randomBytes(32).toString("base64url");
    // every browser page that is opened gets one; old ones of the same kind make room
    const same = this.records.filter((record) => record.role === role && record.name === name);
    if (same.length >= 20) this.records = this.records.filter((record) => record !== same[0]);
    this.records.push({ id: crypto.randomUUID(), role, name, hash: sha256(token), createdAt: new Date().toISOString() });
    this.save();
    return token;
  }

  verify(token: string): { id: string; role: Role; name: string } | null {
    const hash = Buffer.from(sha256(token), "hex");
    for (const record of this.records) {
      const candidate = Buffer.from(record.hash, "hex");
      if (candidate.length === hash.length && crypto.timingSafeEqual(candidate, hash)) {
        return { id: record.id, role: record.role, name: record.name };
      }
    }
    return null;
  }

  revokeAll(): void {
    this.records = [];
    this.save();
  }

  list(): Array<Omit<TokenRecord, "hash">> {
    return this.records.map(({ hash: _hash, ...rest }) => rest);
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.records, null, 2));
  }
}

/**
 * Instead of a code the person would have to type: a new random key at every start, left in a file only
 * this Windows account can open. The panel, the browser page we open and the simulated Premiere get it
 * from there. A website cannot read files, and a program that can read it could edit the project anyway.
 */
export class LocalKey {
  readonly value = crypto.randomBytes(32).toString("base64url");

  matches(given: string): boolean {
    const a = Buffer.from(given);
    const b = Buffer.from(this.value);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
}

/** The Host header must name this server on loopback. Defeats DNS-rebinding attacks. */
export function isAllowedHost(hostHeader: string | undefined, port: number): boolean {
  return hostHeader === `127.0.0.1:${port}` || hostHeader === `localhost:${port}`;
}

/**
 * Browsers always send Origin on WebSocket handshakes and on cross-site requests, so a web page
 * open in the user's browser cannot reach the bridge. Non-browser clients send no Origin.
 */
export function isAllowedOrigin(origin: string | undefined, port: number, extraAllowed: readonly string[] = []): boolean {
  if (origin === undefined) return true;
  if (origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`) return true;
  return extraAllowed.includes(origin);
}
