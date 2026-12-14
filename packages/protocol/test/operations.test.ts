import assert from "node:assert/strict";
import { test } from "node:test";
import { OperationError, OperationSchema, checkPlan, describeOperation, inverseOf, locateClip, missingDependencies, simulate, verify, withImpliedDependencies } from "../src/index.ts";
import type { Clip, Operation, SequenceSnapshot } from "../src/index.ts";

const clip = (id: string, start: number, end: number, extra: Partial<Clip> = {}): Clip => ({
  id,
  name: id,
  start,
  end,
  sourceIn: 10,
  sourceOut: 10 + (end - start),
  speed: 1,
  reversed: false,
  disabled: false,
  selected: false,
  kind: "video",
  ...extra,
});

const sequence = (): SequenceSnapshot => ({
  id: "s",
  name: "Seq",
  frameRate: 30,
  width: 1920,
  height: 1080,
  duration: 30,
  videoTracks: [
    { index: 0, name: "V1", muted: false, clips: [clip("a", 0, 10), clip("b", 10, 20), clip("c", 25, 30)] },
    { index: 1, name: "V2", muted: false, clips: [clip("d", 2, 6)] },
  ],
  audioTracks: [{ index: 0, name: "A1", muted: false, clips: [clip("x", 0, 10, { kind: "audio" })] }],
  markers: [{ name: "m1", start: 5, duration: 0, type: "Comment" }],
});

const get = (s: SequenceSnapshot, id: string) => locateClip(s, id)!;

test("move: changes time, keeps length, leaves the input untouched", () => {
  const before = sequence();
  const after = simulate(before, { type: "clip.move", clipId: "b", start: 12 });
  assert.deepEqual([get(after, "b").clip.start, get(after, "b").clip.end], [12, 22]);
  assert.equal(get(before, "b").clip.start, 10, "simulate must not modify its input");
});

test("move: refuses overlaps and unknown tracks, allows touching edges and other tracks", () => {
  const s = sequence();
  assert.throws(() => simulate(s, { type: "clip.move", clipId: "b", start: 20 }), OperationError, "would overlap c");
  assert.throws(() => simulate(s, { type: "clip.move", clipId: "b", start: 5 }), /overlap "a"/);
  assert.throws(() => simulate(s, { type: "clip.move", clipId: "b", start: 0, trackIndex: 7 }), /no video track 8/);
  assert.equal(get(simulate(s, { type: "clip.move", clipId: "b", start: 15 }), "b").clip.end, 25, "ending exactly where c starts is fine");
  const moved = simulate(s, { type: "clip.move", clipId: "b", start: 10, trackIndex: 1 });
  assert.equal(get(moved, "b").track.name, "V2");
  assert.equal(moved.videoTracks[0]!.clips.some((c) => c.id === "b"), false);
  assert.throws(() => simulate(s, { type: "clip.move", clipId: "b", start: 0, trackIndex: 1 }), /overlap "d"/);
  assert.throws(() => simulate(s, { type: "clip.move", clipId: "gone", start: 0 }), /no longer on the timeline/);
});

test("trim: moves the edges and keeps the frames in place", () => {
  const s = sequence();
  const after = get(simulate(s, { type: "clip.trim", clipId: "b", start: 12, end: 18 }), "b").clip;
  assert.deepEqual([after.start, after.end, after.sourceIn, after.sourceOut], [12, 18, 12, 18]);
  // the frame that was at timeline 15 (source 15) is still at 15
  assert.equal(after.sourceIn + (15 - after.start), 15);
});

test("trim: speed, reverse, and the limits", () => {
  const s = sequence();
  s.videoTracks[0]!.clips[1] = clip("b", 10, 20, { speed: 2, sourceIn: 10, sourceOut: 30 });
  const fast = get(simulate(s, { type: "clip.trim", clipId: "b", start: 12, end: 20 }), "b").clip;
  assert.deepEqual([fast.sourceIn, fast.sourceOut], [14, 30]);

  s.videoTracks[0]!.clips[1] = clip("b", 10, 20, { reversed: true });
  const reversed = get(simulate(s, { type: "clip.trim", clipId: "b", start: 12, end: 20 }), "b").clip;
  assert.deepEqual([reversed.sourceIn, reversed.sourceOut], [10, 18], "a reversed clip loses the end of its source when its head is trimmed");

  assert.throws(() => simulate(sequence(), { type: "clip.trim", clipId: "b", start: 15, end: 15 }), /no length/);
  assert.throws(() => simulate(sequence(), { type: "clip.trim", clipId: "b", start: 10, end: 26 }), /overlap "c"/);
  const head = sequence();
  head.videoTracks[0]!.clips[2] = clip("c", 25, 30, { sourceIn: 1, sourceOut: 6 });
  assert.throws(() => simulate(head, { type: "clip.trim", clipId: "c", start: 22, end: 30 }), /no more source media/);
});

test("remove, disable and markers", () => {
  const s = sequence();
  const removed = simulate(s, { type: "clip.remove", clipId: "c" });
  assert.equal(locateClip(removed, "c"), null);
  assert.equal(removed.duration, 20, "duration follows the last clip");
  assert.equal(get(simulate(s, { type: "clip.setDisabled", clipId: "a", disabled: true }), "a").clip.disabled, true);
  const added = simulate(s, { type: "marker.add", name: "m2", start: 1, duration: 0, markerType: "Comment" });
  assert.deepEqual(added.markers.map((m) => m.name), ["m2", "m1"]);
  assert.throws(() => simulate(s, { type: "marker.add", name: "m1", start: 5, duration: 0, markerType: "Comment" }), /already exists/);
  assert.equal(simulate(s, { type: "marker.remove", name: "m1", start: 5 }).markers.length, 0);
  assert.throws(() => simulate(s, { type: "marker.remove", name: "nope", start: 5 }), /no longer there/);
});

test("every reversible operation's inverse restores the sequence exactly", () => {
  const operations: Operation[] = [
    { type: "clip.move", clipId: "b", start: 12 },
    { type: "clip.move", clipId: "b", start: 10, trackIndex: 1 },
    { type: "clip.trim", clipId: "b", start: 12, end: 17 },
    { type: "clip.setDisabled", clipId: "a", disabled: true },
    { type: "marker.add", name: "new", start: 3, duration: 1, markerType: "Chapter" },
    { type: "marker.remove", name: "m1", start: 5 },
  ];
  for (const op of operations) {
    const before = sequence();
    const inverse = inverseOf(op, before);
    assert.ok(inverse, `${op.type} should have an inverse`);
    assert.deepEqual(simulate(simulate(before, op), inverse), before, `${op.type} round trip`);
  }
  assert.equal(inverseOf({ type: "clip.remove", clipId: "a" }, sequence()), null, "remove has no inverse");
});

test("verify passes on the predicted result and names what differs otherwise", () => {
  const before = sequence();
  const op: Operation = { type: "clip.move", clipId: "b", start: 12 };
  const expected = simulate(before, op);
  assert.deepEqual(verify(op, expected, expected), []);
  assert.match(verify(op, expected, before).join(" "), /Start is 00:00:10:00, expected 00:00:12:00/);

  const within = structuredClone(expected);
  get(within, "b").clip.start += 0.01; // less than half a frame
  get(within, "b").clip.end += 0.01;
  assert.deepEqual(verify(op, expected, within), []);

  const remove: Operation = { type: "clip.remove", clipId: "c" };
  assert.deepEqual(verify(remove, simulate(before, remove), before), ["The clip is still on the timeline."]);
  const marker: Operation = { type: "marker.add", name: "z", start: 1, duration: 0, markerType: "Comment" };
  assert.deepEqual(verify(marker, simulate(before, marker), before), ["The marker was not added."]);
  // the clip may come back under a different id
  const renamed = structuredClone(expected);
  get(renamed, "b").clip.id = "b2";
  assert.deepEqual(verify(op, expected, renamed, "b2"), []);
  assert.deepEqual(verify(op, expected, renamed), ["The clip could not be found after the change."]);
});

test("plans: implied dependencies, missing dependencies and cascading issues", () => {
  const steps = withImpliedDependencies([
    { id: "1", operation: { type: "clip.move", clipId: "b", start: 12 }, dependsOn: [] },
    { id: "2", operation: { type: "clip.setDisabled", clipId: "a", disabled: true }, dependsOn: [] },
    { id: "3", operation: { type: "clip.trim", clipId: "b", start: 13, end: 20 }, dependsOn: [] },
  ]);
  assert.deepEqual(steps.map((s) => s.dependsOn), [[], [], ["1"]]);
  assert.deepEqual(missingDependencies(steps, ["3"]), ["1"]);
  assert.deepEqual(missingDependencies(steps, ["1", "3"]), []);
  assert.deepEqual(missingDependencies(steps, ["2"]), []);

  const ok = checkPlan(sequence(), steps);
  assert.deepEqual(ok.issues, {});
  assert.deepEqual([get(ok.result, "b").clip.start, get(ok.result, "b").clip.end], [13, 20]);

  const broken = withImpliedDependencies([
    { id: "1", operation: { type: "clip.move", clipId: "b", start: 22 }, dependsOn: [] }, // overlaps c
    { id: "2", operation: { type: "clip.trim", clipId: "b", start: 22, end: 24 }, dependsOn: [] },
    { id: "3", operation: { type: "clip.setDisabled", clipId: "a", disabled: true }, dependsOn: [] },
  ]);
  const check = checkPlan(sequence(), broken);
  assert.match(check.issues["1"]!, /overlap/);
  assert.match(check.issues["2"]!, /depends on a step that cannot run/);
  assert.equal(check.issues["3"], undefined, "an unrelated step is still fine");
  assert.equal(get(check.result, "a").clip.disabled, true);
});

test("a later step sees the result of an earlier one", () => {
  // b can only move to 22 after c has been removed
  const steps = [
    { id: "1", operation: { type: "clip.remove", clipId: "c" } as Operation, dependsOn: [] },
    { id: "2", operation: { type: "clip.move", clipId: "b", start: 22 } as Operation, dependsOn: [] },
  ];
  assert.deepEqual(checkPlan(sequence(), steps).issues, {});
  assert.match(checkPlan(sequence(), [steps[1]!]).issues["2"]!, /overlap/);
});

test("descriptions read like sentences, and the schema rejects bad input", () => {
  const s = sequence();
  assert.equal(describeOperation({ type: "clip.move", clipId: "b", start: 12 }, s), 'Move "b" on V1 from 00:00:10:00 to 00:00:12:00');
  assert.equal(describeOperation({ type: "clip.move", clipId: "b", start: 10, trackIndex: 1 }, s), 'Move "b" on V1 from 00:00:10:00 to 00:00:10:00 on V2');
  assert.equal(describeOperation({ type: "clip.remove", clipId: "zz" }, s), "Remove a clip that is no longer on the timeline");
  assert.equal(describeOperation({ type: "marker.add", name: "Hi", start: 1.5, duration: 0, markerType: "Comment" }, s), 'Add marker "Hi" at 00:00:01:15');

  assert.equal(OperationSchema.safeParse({ type: "clip.move", clipId: "b", start: -1 }).success, false);
  assert.equal(OperationSchema.safeParse({ type: "clip.explode", clipId: "b" }).success, false);
  assert.equal(OperationSchema.safeParse({ type: "clip.move", clipId: "b", start: Number.POSITIVE_INFINITY }).success, false);
  assert.equal(OperationSchema.safeParse({ type: "marker.add", name: "", start: 1 }).success, false);
  assert.deepEqual(OperationSchema.parse({ type: "marker.add", name: "n", start: 1 }), { type: "marker.add", name: "n", start: 1, duration: 0, markerType: "Comment" });
});
