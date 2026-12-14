// Letting the person's own Claude Code (in a terminal, outside the panel) use Vibe's tools.
//
// Off unless they switch it on (setup/claude-code.ts). Switching it on writes a random key to the
// data folder, which only their Windows account can read; switching it off deletes the key, and
// with no key the bridge answers nobody. The key is read on every request, so both take effect at once.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const file = (dataDir: string) => path.join(dataDir, "outside-access.json");

export function readOutsideKey(dataDir: string): string | null {
  try {
    const { key } = JSON.parse(fs.readFileSync(file(dataDir), "utf8")) as { key?: unknown };
    return typeof key === "string" && key.length >= 32 ? key : null;
  } catch {
    return null;
  }
}

export function allowOutside(dataDir: string): void {
  if (readOutsideKey(dataDir)) return;
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file(dataDir), JSON.stringify({ key: crypto.randomBytes(32).toString("base64url") }), { mode: 0o600 });
}

export function forbidOutside(dataDir: string): void {
  fs.rmSync(file(dataDir), { force: true });
}

export function outsideAllowed(dataDir: string, authorization: string | undefined): boolean {
  const key = readOutsideKey(dataDir);
  const given = /^Bearer (.+)$/.exec(authorization ?? "")?.[1];
  if (!key || !given) return false;
  const digest = (value: string) => crypto.createHash("sha256").update(value).digest();
  return crypto.timingSafeEqual(digest(key), digest(given));
}
