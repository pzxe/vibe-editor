import assert from "node:assert/strict";
import { test } from "node:test";
import type { Clip, ProjectSnapshot } from "@vibe/protocol";
import { ContextStore, diffSnapshots } from "../src/context/store.ts";

const clip = (id: string, start: number, extra: Partial<Clip> = {}): Clip => ({
  id,
  name: id,
  start,
  end: start + 5,
  sourceIn: 0,
  sourceOut: 5,
  speed: 1,
  reversed: false,
  disabled: false,
  selected: false,
  kind: "video",
  ...extra,
});

const snapshot = (version: number, clips: Clip[], sequenceId = "s1"): ProjectSnapshot => ({
  version,
  takenAt: "t",
  project: { name: "p" },
  sequence: { id: sequenceId, name: "seq", frameRate: 30, width: 1920, height: 1080, duration: 60, videoTracks: [{ index: 0, name: "V1", muted: false, clips }], audioTracks: [], markers: [] },
});

test("diff reports added, removed and changed clips", () => {
  const diff = diffSnapshots(snapshot(1, [clip("a", 0), clip("b", 5), clip("c", 10)]), snapshot(2, [clip("a", 0), clip("b", 6), clip("d", 20)]));
  assert.deepEqual(diff.added, ["d"]);
  assert.deepEqual(diff.removed, ["c"]);
  assert.deepEqual(diff.changed, ["b"]);
  assert.equal(diff.sequenceChanged, false);
  assert.equal(diff.selectionChanged, false);
});

test("a selection-only change is not reported as an edit", () => {
  const diff = diffSnapshots(snapshot(1, [clip("a", 0)]), snapshot(2, [clip("a", 0, { selected: true })]));
  assert.deepEqual(diff.changed, []);
  assert.equal(diff.selectionChanged, true);
});

test("diff against nothing, and a sequence switch", () => {
  assert.deepEqual(diffSnapshots(null, snapshot(1, [clip("a", 0)])).added, ["a"]);
  assert.equal(diffSnapshots(snapshot(1, []), snapshot(2, [], "s2")).sequenceChanged, true);
  assert.deepEqual(diffSnapshots(snapshot(1, [clip("a", 0)]), null).removed, ["a"]);
});

test("the store refuses snapshots that arrive out of order", () => {
  const store = new ContextStore();
  assert.ok(store.accept(snapshot(2, [clip("a", 0)])));
  assert.equal(store.accept(snapshot(2, [clip("a", 9)])), null);
  assert.equal(store.accept(snapshot(1, [clip("a", 9)])), null);
  assert.equal(store.snapshot?.sequence?.videoTracks[0]?.clips[0]?.start, 0);
});

test("dirty is cleared by a new snapshot, and clear() forgets everything", () => {
  const store = new ContextStore();
  store.accept(snapshot(1, [clip("a", 0)]));
  store.markDirty();
  assert.equal(store.dirty, true);
  store.accept(snapshot(2, [clip("a", 1)]));
  assert.equal(store.dirty, false);
  assert.deepEqual([...store.clipIds()], ["a"]);
  store.clear();
  assert.equal(store.snapshot, null);
  assert.equal(store.clipIds().size, 0);
});
