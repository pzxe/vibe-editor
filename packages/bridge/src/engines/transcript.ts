// The canonical transcript: what was said, independent of which engine said it.
//
// Each engine also keeps its own native history (the Claude API engine keeps full message
// blocks, Claude Code keeps a session). When the person switches engine, the new one has not
// seen the earlier turns, so they are handed over once as plain text: the "seed".
import type { EngineId } from "@vibe/protocol";

export interface TranscriptTurn {
  role: "user" | "assistant";
  text: string;
  engine: EngineId;
}

/** Longest seed handed to an engine, in characters. Older turns are dropped first. */
export const SEED_LIMIT = 24_000;

export class Transcript {
  private turns: TranscriptTurn[] = [];
  /** per engine: how many turns it already has in its own history */
  private seen = new Map<EngineId, number>();

  get length(): number {
    return this.turns.length;
  }

  add(turn: TranscriptTurn): void {
    this.turns.push(turn);
  }

  /** The turns this engine has not seen, as text to put in front of the next message; null when there are none. */
  seedFor(engine: EngineId): string | null {
    const unseen = this.turns.slice(this.seen.get(engine) ?? 0);
    return unseen.length === 0 ? null : renderSeed(unseen);
  }

  /** Call after an engine finished a turn: it now knows everything up to here. */
  markSeen(engine: EngineId): void {
    this.seen.set(engine, this.turns.length);
  }

  clear(): void {
    this.turns = [];
    this.seen.clear();
  }
}

export function renderSeed(turns: TranscriptTurn[], limit = SEED_LIMIT): string {
  const lines: string[] = [];
  let size = 0;
  let dropped = 0;
  // newest first, so that what gets dropped is the oldest
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i]!;
    const line = `${turn.role === "user" ? "Person" : "Assistant"}: ${turn.text.trim()}`;
    if (size + line.length > limit && lines.length > 0) {
      dropped = i + 1;
      break;
    }
    lines.unshift(line);
    size += line.length;
  }
  const head =
    "Earlier in this conversation (handled by a different engine, shown here so you have the context). " +
    "Clip ids and timeline details mentioned in it may be out of date: read the timeline again before relying on them." +
    (dropped > 0 ? ` The ${dropped} oldest message${dropped === 1 ? " was" : "s were"} left out for length.` : "");
  return `<earlier_conversation>\n${head}\n\n${lines.join("\n\n")}\n</earlier_conversation>`;
}

/** The message an engine is actually given for this turn. */
export function withSeed(seed: string | null, text: string): string {
  return seed ? `${seed}\n\n${text}` : text;
}
