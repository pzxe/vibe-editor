// Workflow packs: folders that teach Claude how to do one kind of job.
//
// A pack is `pack.json` (what it is, when to use it, which tools it relies on) and
// `instructions.md` (the steps, for Claude to read when a request matches). A pack is text.
// It carries no code: the helper tools some built-in packs name live in the bridge itself, and
// a pack that someone else wrote can only point at tools that already exist. So a pack can
// never do more than Claude could already do without it.
//
// Built-in packs come with Vibe Editor and start switched on. Packs the person adds go in
// `<dataDir>/packs/<id>/` and start switched off.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Logger } from "../logger.ts";

const MAX_INSTRUCTIONS = 20_000;
const MAX_PACKS = 64;

export const ManifestSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/),
  title: z.string().min(1).max(60),
  /** one or two sentences for the person */
  description: z.string().min(1).max(300),
  /** for Claude: the kind of request this pack is for */
  whenToUse: z.string().min(1).max(400),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  author: z.string().max(80).optional(),
  /** registry names of the tools and editing operations the steps rely on */
  uses: z.array(z.string().regex(/^[a-z]+(\.[a-zA-Z]+)+$/)).min(1).max(40),
});
export type Manifest = z.infer<typeof ManifestSchema>;

export interface Pack {
  manifest: Manifest;
  instructions: string;
  builtIn: boolean;
}

/** What one thing a pack relies on is, and whether it can be used right now. */
export interface Need {
  name: string;
  title: string;
  /** read: looks only. analyze: examines media. generate: makes files in Vibe Editor's own folders. edit: changes the timeline. remove: takes something off the timeline (always asks first). */
  risk: "read" | "analyze" | "generate" | "edit" | "remove";
  /** why it cannot be used now; null when it can */
  missing: string | null;
}

export interface PackStatus {
  id: string;
  title: string;
  description: string;
  whenToUse: string;
  version: string;
  author: string | null;
  builtIn: boolean;
  enabled: boolean;
  /** every tool it relies on can be used right now */
  available: boolean;
  /** why not, in words for the person; null when available */
  reason: string | null;
  needs: Need[];
}

export interface Packs {
  /** Every pack found, with whether it is switched on and whether it can run now. `describe` answers for one tool or operation name; null means "no such thing". */
  list(describe: (name: string) => Omit<Need, "name"> | null): PackStatus[];
  setEnabled(id: string, enabled: boolean): boolean;
  /** The steps of a pack, or null when there is no such pack. */
  open(id: string): Pack | null;
}

export interface PacksOptions {
  /** the packs that come with Vibe Editor */
  builtInDir: string;
  /** the packs the person added */
  userDir: string;
  /** where the on/off choices are kept */
  stateFile: string;
  log: Logger;
}

function readPack(dir: string, builtIn: boolean, log: Logger): Pack | null {
  try {
    const manifest = ManifestSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, "pack.json"), "utf8")));
    // the folder's name is the id, so two folders can never claim the same pack
    if (manifest.id !== path.basename(dir)) throw new Error("the id does not match the folder name");
    const file = path.join(dir, "instructions.md");
    if (fs.statSync(file).size > MAX_INSTRUCTIONS) throw new Error("instructions.md is too long");
    const instructions = fs.readFileSync(file, "utf8").trim();
    if (instructions === "") throw new Error("instructions.md is empty");
    return { manifest, instructions, builtIn };
  } catch (error) {
    log.warn("packs.unreadable", { pack: path.basename(dir), builtIn, error: error as Error });
    return null;
  }
}

function scan(dir: string, builtIn: boolean, log: Logger): Pack[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  } catch {
    return [];
  }
  return names.slice(0, MAX_PACKS).flatMap((name) => readPack(path.join(dir, name), builtIn, log) ?? []);
}

export function createPacks(options: PacksOptions): Packs {
  const builtIn = scan(options.builtInDir, true, options.log);
  let choices: Record<string, boolean> = {};
  try {
    choices = z.record(z.string(), z.boolean()).parse(JSON.parse(fs.readFileSync(options.stateFile, "utf8")));
  } catch {
    /* no choices made yet */
  }
  /** Read afresh each time, so a pack dropped into the folder shows up without a restart. A built-in pack's id cannot be taken over. */
  const all = (): Pack[] => {
    const taken = new Set(builtIn.map((pack) => pack.manifest.id));
    return [...builtIn, ...scan(options.userDir, false, options.log).filter((pack) => !taken.has(pack.manifest.id))].slice(0, MAX_PACKS);
  };
  const isEnabled = (pack: Pack) => choices[pack.manifest.id] ?? pack.builtIn;

  return {
    list(describe) {
      return all().map((pack) => {
        const needs: Need[] = pack.manifest.uses.map((name) => {
          const known = describe(name);
          return known ? { name, ...known } : { name, title: name, risk: "edit", missing: "This version of Vibe Editor has nothing called that." };
        });
        const missing = needs.filter((need) => need.missing !== null);
        return {
          id: pack.manifest.id,
          title: pack.manifest.title,
          description: pack.manifest.description,
          whenToUse: pack.manifest.whenToUse,
          version: pack.manifest.version,
          author: pack.manifest.author ?? null,
          builtIn: pack.builtIn,
          enabled: isEnabled(pack),
          available: missing.length === 0,
          reason: missing.length === 0 ? null : `Needs ${missing.map((need) => need.title).join(", ")}: ${missing[0]!.missing}`,
          needs,
        };
      });
    },
    setEnabled(id, enabled) {
      const pack = all().find((candidate) => candidate.manifest.id === id);
      if (!pack) return false;
      choices = { ...choices, [id]: enabled };
      try {
        fs.mkdirSync(path.dirname(options.stateFile), { recursive: true });
        fs.writeFileSync(options.stateFile, JSON.stringify(choices, null, 2));
      } catch (error) {
        options.log.warn("packs.save_failed", { error: error as Error });
      }
      options.log.info("packs.set", { pack: id, enabled, builtIn: pack.builtIn });
      return true;
    },
    open: (id) => all().find((pack) => pack.manifest.id === id) ?? null,
  };
}
