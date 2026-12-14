// Puts plug-in files into the two shared folders Premiere reads effects from, or takes them out.
// Those folders belong to Windows' administrators, so this runs as its own short program with the
// administrator's permission (setup.mjs place <job> <fingerprint>), which Windows asks for.
//
// It trusts nothing but the fingerprint it was started with: the job must match it, every file must
// match the fingerprint in the job after it was copied, and no path may lie outside the two folders.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

export interface SharedFolders {
  /** video effects and importers */
  effects: string;
  /** audio effects (VST3) */
  sounds: string;
}

export const sharedFolders = (env: NodeJS.ProcessEnv = process.env): SharedFolders => {
  const programs = env.ProgramFiles ?? "C:\\Program Files";
  return {
    effects: path.join(programs, "Adobe", "Common", "Plug-ins", "7.0", "MediaCore"),
    sounds: path.join(env.CommonProgramFiles ?? path.join(programs, "Common Files"), "VST3"),
  };
};

const JobSchema = z.object({
  copy: z.array(z.object({ from: z.string(), to: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/) })).max(2000),
  remove: z.array(z.string()).max(50),
});
export type PlaceJob = z.infer<typeof JobSchema>;

export const PLACED = 0;
export const NOT_ALLOWED = 2;
export const IN_USE = 3;
export const NOT_PLACED = 4;

export const sha256 = (data: string | Buffer) => crypto.createHash("sha256").update(data).digest("hex");
const isLocked = (error: unknown) => ["EBUSY", "EPERM", "ETXTBSY"].includes((error as NodeJS.ErrnoException).code ?? "");

export function place(job: PlaceJob, folders: SharedFolders): number {
  const allowed = (target: string) => path.isAbsolute(target) && path.normalize(target) === target && [folders.effects, folders.sounds].some((root) => target.startsWith(root + path.sep));
  if (![...job.remove, ...job.copy.map((file) => file.to)].every(allowed)) return NOT_ALLOWED;
  const made: string[] = [];
  const aside: Array<[string, string]> = [];
  try {
    // A file Premiere has loaded cannot be deleted, so what is there is moved aside first: all of it goes, or none.
    for (const target of job.remove) {
      if (!fs.existsSync(target)) continue;
      const old = `${target}.vibe-old`;
      fs.rmSync(old, { recursive: true, force: true });
      fs.renameSync(target, old);
      aside.push([target, old]);
    }
    for (const { from, to, sha256: expected } of job.copy) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      const fresh = `${to}.vibe-new`;
      made.push(fresh);
      fs.copyFileSync(from, fresh);
      if (sha256(fs.readFileSync(fresh)) !== expected) throw new Error("changed on the way");
      fs.renameSync(fresh, to);
      made[made.length - 1] = to;
    }
  } catch (error) {
    for (const file of made) fs.rmSync(file, { force: true });
    for (const [target, old] of aside.reverse()) {
      fs.rmSync(target, { recursive: true, force: true });
      fs.renameSync(old, target);
    }
    return isLocked(error) ? IN_USE : NOT_PLACED;
  }
  // A loaded file can be renamed but not deleted: Premiere no longer finds it under this name,
  // and the next time something is put there the rest is cleared away.
  for (const [, old] of aside) {
    try {
      fs.rmSync(old, { recursive: true, force: true, maxRetries: 3 });
    } catch {}
  }
  return PLACED;
}

/** What "setup.mjs place" does. */
export function placeFromFile(file: string, fingerprint: string, folders = sharedFolders()): number {
  try {
    const text = fs.readFileSync(file, "utf8");
    if (sha256(text) !== fingerprint) return NOT_ALLOWED;
    return place(JobSchema.parse(JSON.parse(text)), folders);
  } catch {
    return NOT_PLACED;
  }
}
