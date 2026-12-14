// Holds the bridge's current knowledge of the Premiere project: the latest snapshot,
// whether it is known to be out of date, and the playhead.
import { allClips } from "@vibe/protocol";
import type { Clip, ProjectSnapshot } from "@vibe/protocol";

export interface SnapshotDiff {
  sequenceChanged: boolean;
  added: string[];
  removed: string[];
  /** clips present in both whose timing, state, name, effects or transitions changed (selection excluded) */
  changed: string[];
  /** a track was renamed, muted or unmuted */
  tracksChanged: boolean;
  selectionChanged: boolean;
}

const timingKey = (c: Clip) => [c.name, c.start, c.end, c.sourceIn, c.sourceOut, c.speed, c.reversed, c.disabled, c.kind, JSON.stringify([c.effects ?? [], c.transitionIn ?? null, c.transitionOut ?? null])].join("|");
const trackKey = (snapshot: ProjectSnapshot["sequence"]) => (snapshot ? [...snapshot.videoTracks, ...snapshot.audioTracks].map((t) => `${t.name}:${t.muted}`).join("|") : "");

export function diffSnapshots(before: ProjectSnapshot | null, after: ProjectSnapshot | null): SnapshotDiff {
  const a = before?.sequence ?? null;
  const b = after?.sequence ?? null;
  const diff: SnapshotDiff = { sequenceChanged: a?.id !== b?.id, added: [], removed: [], changed: [], tracksChanged: trackKey(a) !== trackKey(b), selectionChanged: false };
  const beforeClips = new Map((a ? allClips(a) : []).map((c) => [c.id, c]));
  const afterClips = new Map((b ? allClips(b) : []).map((c) => [c.id, c]));
  for (const [id, clip] of afterClips) {
    const old = beforeClips.get(id);
    if (!old) diff.added.push(id);
    else {
      if (timingKey(old) !== timingKey(clip)) diff.changed.push(id);
      if (old.selected !== clip.selected) diff.selectionChanged = true;
    }
  }
  for (const id of beforeClips.keys()) if (!afterClips.has(id)) diff.removed.push(id);
  return diff;
}

export class ContextStore {
  snapshot: ProjectSnapshot | null = null;
  receivedAt: string | null = null;
  /** true between the executor reporting a change and delivering the new snapshot */
  dirty = false;
  playheadSeconds = 0;

  /** Returns the diff against the previous snapshot, or null when the snapshot is rejected as out of order. */
  accept(snapshot: ProjectSnapshot): SnapshotDiff | null {
    if (this.snapshot && snapshot.version <= this.snapshot.version) return null;
    const diff = diffSnapshots(this.snapshot, snapshot);
    this.snapshot = snapshot;
    this.receivedAt = new Date().toISOString();
    this.dirty = false;
    return diff;
  }

  markDirty(): void {
    this.dirty = true;
  }

  /** Called when the executor disconnects: what we hold no longer describes anything live. */
  clear(): void {
    this.snapshot = null;
    this.receivedAt = null;
    this.dirty = false;
    this.playheadSeconds = 0;
  }

  clipIds(): Set<string> {
    return new Set(this.snapshot?.sequence ? allClips(this.snapshot.sequence).map((c) => c.id) : []);
  }
}
