import assert from "node:assert/strict";
import { test } from "node:test";
import { ProjectSnapshotSchema, formatTimecode, snapToFrame, sourceToTimeline, timelineToSource } from "../src/index.ts";

const base = { start: 10, end: 20, sourceIn: 5, sourceOut: 15, speed: 1, reversed: false };
const near = (actual: number | null, expected: number) => assert.ok(actual !== null && Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test("maps timeline time to source time through a trim", () => {
  near(timelineToSource(base, 10), 5);
  near(timelineToSource(base, 14.5), 9.5);
  near(timelineToSource(base, 20), 15);
  assert.equal(timelineToSource(base, 9.9), null);
  assert.equal(timelineToSource(base, 20.1), null);
});

test("maps source time back to the timeline, and reports trimmed-away source as null", () => {
  near(sourceToTimeline(base, 9.5), 14.5);
  assert.equal(sourceToTimeline(base, 2), null, "before the in point");
  assert.equal(sourceToTimeline(base, 16), null, "after the out point");
});

test("handles speed changes", () => {
  const fast = { start: 10, end: 15, sourceIn: 0, sourceOut: 10, speed: 2, reversed: false };
  near(timelineToSource(fast, 12), 4);
  near(sourceToTimeline(fast, 4), 12);
  const slow = { start: 0, end: 20, sourceIn: 0, sourceOut: 10, speed: 0.5, reversed: false };
  near(timelineToSource(slow, 10), 5);
  near(sourceToTimeline(slow, 5), 10);
});

test("handles reversed clips", () => {
  const reversed = { ...base, reversed: true };
  near(timelineToSource(reversed, 10), 15);
  near(timelineToSource(reversed, 20), 5);
  near(sourceToTimeline(reversed, 15), 10);
  near(sourceToTimeline(reversed, 7), 18);
});

test("round-trips at frame boundaries", () => {
  for (let frame = 0; frame <= 300; frame += 7) {
    const t = 10 + frame / 30;
    const source = timelineToSource(base, t);
    assert.ok(source !== null);
    near(sourceToTimeline(base, source), t);
  }
});

test("formats timecode", () => {
  assert.equal(formatTimecode(0, 30), "00:00:00:00");
  assert.equal(formatTimecode(1.5, 30), "00:00:01:15");
  assert.equal(formatTimecode(3661 + 29 / 30, 30), "01:01:01:29");
  assert.equal(formatTimecode(59.999, 30), "00:01:00:00", "rounds to the nearest frame");
  assert.equal(formatTimecode(1, 23.976), "00:00:01:00");
});

test("snaps to frames", () => {
  near(snapToFrame(1.01, 30), 1);
  near(snapToFrame(1.02, 30), 1 + 1 / 30);
});

test("snapshot schema rejects negative times and oversized input", () => {
  const clip = { id: "c", name: "n", start: 0, end: 1, sourceIn: 0, sourceOut: 1, speed: 1, reversed: false, disabled: false, selected: false, kind: "video" };
  const snapshot = (c: unknown) => ({
    version: 1,
    takenAt: "now",
    project: { name: "p" },
    sequence: { id: "s", name: "s", frameRate: 30, width: 1920, height: 1080, duration: 1, videoTracks: [{ index: 0, name: "V1", muted: false, clips: [c] }], audioTracks: [], markers: [] },
  });
  assert.equal(ProjectSnapshotSchema.safeParse(snapshot(clip)).success, true);
  assert.equal(ProjectSnapshotSchema.safeParse(snapshot({ ...clip, start: -1 })).success, false);
  assert.equal(ProjectSnapshotSchema.safeParse(snapshot({ ...clip, speed: 0 })).success, false);
  assert.equal(ProjectSnapshotSchema.safeParse(snapshot({ ...clip, kind: "hologram" })).success, false);
  assert.equal(ProjectSnapshotSchema.safeParse(snapshot({ ...clip, start: Number.NaN })).success, false);
});
