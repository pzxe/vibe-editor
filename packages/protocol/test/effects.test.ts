// Phase 5 operations: cutting, effects, settings, keyframes with easing, transitions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DESTRUCTIVE, MAX_SAMPLES_PER_SEGMENT, OperationSchema, checkPlan, describeOperation, easeAt, expandKeyframes, inverseOf, locateClip, simulate, verify } from "../src/index.ts";
import type { Clip, Effect, Operation, SequenceSnapshot } from "../src/index.ts";

const motion = (): Effect => ({
  matchName: "motion",
  name: "Motion",
  intrinsic: true,
  params: [
    { index: 0, name: "Position", type: "point", value: [0.5, 0.5], keyframes: [] },
    { index: 1, name: "Scale", type: "number", value: 100, keyframes: [], min: 0, max: 10000 },
    { index: 2, name: "Blend", type: "other", value: null, keyframes: [] },
    { index: 3, name: "Uniform", type: "boolean", value: true, keyframes: [] },
    { index: 4, name: "Tint", type: "color", value: "#ffffff", keyframes: [] },
  ],
});

const clip = (id: string, start: number, end: number, extra: Partial<Clip> = {}): Clip => ({ id, name: id, start, end, sourceIn: 10, sourceOut: 10 + (end - start), speed: 1, reversed: false, disabled: false, selected: false, kind: "video", effects: [motion()], ...extra });

const sequence = (): SequenceSnapshot => ({
  id: "s",
  name: "Seq",
  frameRate: 30,
  width: 1920,
  height: 1080,
  duration: 30,
  videoTracks: [{ index: 0, name: "V1", muted: false, clips: [clip("a", 0, 10), clip("b", 10, 20)] }],
  audioTracks: [{ index: 0, name: "A1", muted: false, clips: [clip("x", 0, 10, { kind: "audio" })] }],
  markers: [],
});

const get = (s: SequenceSnapshot, id: string) => locateClip(s, id)!.clip;
const op = (raw: unknown): Operation => OperationSchema.parse(raw);
const scale = (s: SequenceSnapshot, id = "a") => get(s, id).effects![0]!.params[1]!;

test("easing: the curves start at 0, end at 1, and bend the right way", () => {
  for (const ease of ["linear", "easeIn", "easeOut", "easeInOut"] as const) {
    assert.equal(easeAt(ease, 0), 0);
    assert.equal(easeAt(ease, 1), 1);
  }
  assert.ok(easeAt("easeIn", 0.5) < 0.5, "ease in is behind a straight line at the midpoint");
  assert.ok(easeAt("easeOut", 0.5) > 0.5, "ease out is ahead of it");
  assert.equal(easeAt("easeInOut", 0.5), 0.5);
  assert.equal(easeAt("hold", 0.99), 0);
  assert.equal(easeAt("easeIn", -3), 0, "out-of-range input is clamped");
});

test("easing sampler: an eased move becomes frame-aligned keyframes along the curve; straight moves get none", () => {
  const straight = expandKeyframes([{ time: 0, value: 0, ease: "linear" }, { time: 2, value: 100, ease: "linear" }], 30);
  assert.equal(straight.length, 2);

  const eased = expandKeyframes([{ time: 0, value: 0, ease: "easeIn" }, { time: 1, value: 100, ease: "linear" }], 30);
  assert.equal(eased.length, 16, "one second at 30 fps: the two ends and a sample every 2 frames between them");
  assert.deepEqual([eased[0]!.value, eased[eased.length - 1]!.value], [0, 100]);
  for (let i = 1; i < eased.length; i++) {
    assert.ok(eased[i]!.time > eased[i - 1]!.time, "times increase");
    assert.ok((eased[i]!.value as number) >= (eased[i - 1]!.value as number), "an ease never goes backwards");
    assert.ok(Math.abs(eased[i]!.time * 30 - Math.round(eased[i]!.time * 30)) < 1e-9, "samples sit on frames");
  }
  const middle = eased.find((key) => Math.abs(key.time - 0.4) < 1e-9)!;
  assert.ok(Math.abs((middle.value as number) - 100 * 0.4 ** 3) < 1e-9, "the value at 0.4 s is the curve's value there");

  const long = expandKeyframes([{ time: 0, value: [0, 0], ease: "easeInOut" }, { time: 60, value: [1, 2], ease: "linear" }], 30);
  assert.equal(long.length, MAX_SAMPLES_PER_SEGMENT + 1, "a long move is capped");
  assert.deepEqual(long[12]!.value, [0.5, 1], "positions are eased on both axes");

  const held = expandKeyframes([{ time: 0, value: 1, ease: "hold" }, { time: 1, value: 2, ease: "linear" }], 30);
  assert.deepEqual(held.map((k) => k.interpolation), ["hold", "linear"]);
  assert.equal(expandKeyframes([{ time: 0, value: 0, ease: "easeOut" }, { time: 1 / 30, value: 1, ease: "linear" }], 30).length, 2, "one frame apart leaves no room for samples");
});

test("split: two pieces that share the cut, both with the effects; refused at or beyond the edges", () => {
  const before = sequence();
  before.videoTracks[0]!.clips[0]!.transitionOut = { matchName: "t", name: "T", duration: 1 };
  const after = simulate(before, { type: "clip.split", clipId: "a", at: 4 });
  const [first, second] = after.videoTracks[0]!.clips;
  assert.deepEqual([first!.start, first!.end, first!.sourceIn, first!.sourceOut], [0, 4, 10, 14]);
  assert.deepEqual([second!.start, second!.end, second!.sourceIn, second!.sourceOut], [4, 10, 14, 20]);
  assert.notEqual(second!.id, first!.id);
  assert.equal(second!.effects!.length, 1);
  assert.equal(first!.transitionOut, undefined, "the transition at the end stays with the end");
  assert.equal(second!.transitionOut!.name, "T");
  assert.equal(after.videoTracks[0]!.clips.length, 3);
  assert.throws(() => simulate(before, { type: "clip.split", clipId: "a", at: 0 }), /inside the clip/);
  assert.throws(() => simulate(before, { type: "clip.split", clipId: "a", at: 10 }), /inside the clip/);
  assert.throws(() => simulate(before, { type: "clip.split", clipId: "a", at: 12 }), /inside the clip/);
  assert.equal(inverseOf({ type: "clip.split", clipId: "a", at: 4 }, before), null, "undone through the checkpoint");

  const reversed = sequence();
  Object.assign(reversed.videoTracks[0]!.clips[0]!, { reversed: true });
  const [r1, r2] = simulate(reversed, { type: "clip.split", clipId: "a", at: 4 }).videoTracks[0]!.clips;
  assert.deepEqual([r1!.sourceIn, r1!.sourceOut, r2!.sourceIn, r2!.sourceOut], [16, 20, 10, 16], "a reversed clip plays its source backwards");
});

test("split: verification finds the second piece by position and reports when it is missing or wrong", () => {
  const before = sequence();
  const split: Operation = { type: "clip.split", clipId: "a", at: 4 };
  const expected = simulate(before, split);
  const actual = structuredClone(expected);
  actual.videoTracks[0]!.clips[1]!.id = "whatever-premiere-called-it";
  assert.deepEqual(verify(split, expected, actual), []);
  actual.videoTracks[0]!.clips[1]!.sourceIn = 0;
  assert.match(verify(split, expected, actual).join(" "), /Second piece: Source in point/);
  assert.match(verify(split, expected, before).join(" "), /End is .* expected/, "nothing happened");
  const onlyTrimmed = structuredClone(expected);
  onlyTrimmed.videoTracks[0]!.clips.splice(1, 1);
  assert.match(verify(split, expected, onlyTrimmed).join(" "), /no second piece/);
});

test("rename and track mute: applied, reversible, verified", () => {
  const before = sequence();
  const rename: Operation = { type: "clip.rename", clipId: "a", name: "Intro" };
  const renamed = simulate(before, rename);
  assert.equal(get(renamed, "a").name, "Intro");
  assert.deepEqual(inverseOf(rename, before), { type: "clip.rename", clipId: "a", name: "a" });
  assert.deepEqual(verify(rename, renamed, renamed), []);
  assert.match(verify(rename, renamed, before).join(" "), /named "a", expected "Intro"/);

  const mute: Operation = { type: "track.setMuted", trackKind: "audio", trackIndex: 0, muted: true };
  const muted = simulate(before, mute);
  assert.equal(muted.audioTracks[0]!.muted, true);
  assert.deepEqual(inverseOf(mute, before), { ...mute, muted: false });
  assert.deepEqual(verify(mute, muted, muted), []);
  assert.match(verify(mute, muted, before).join(" "), /A1 is not muted, expected muted/);
  assert.throws(() => simulate(before, { ...mute, trackIndex: 5 }), /no audio track 6/);
  assert.equal(describeOperation(mute, before), "Mute A1");
});

test("effects: added at the end with unknown settings, for picture and sound; built-in ones cannot be removed", () => {
  const before = sequence();
  const add: Operation = { type: "effect.add", clipId: "a", matchName: "blur" };
  const after = simulate(before, add);
  assert.deepEqual(get(after, "a").effects!.map((e) => [e.matchName, e.params.length]), [["motion", 5], ["blur", 0]]);
  assert.deepEqual(inverseOf(add, before), { type: "effect.remove", clipId: "a", effectIndex: 1, matchName: "blur" });
  assert.equal(get(simulate(before, { type: "effect.add", clipId: "x", matchName: "reverb" }), "x").effects!.at(-1)!.matchName, "reverb");
  assert.throws(() => simulate(before, { type: "effect.remove", clipId: "a", effectIndex: 0 }), /cannot be removed/);
  assert.throws(() => simulate(before, { type: "effect.remove", clipId: "a", effectIndex: 4 }), /no effect number 4/);
  assert.throws(() => simulate(after, { type: "effect.remove", clipId: "a", effectIndex: 1, matchName: "crop" }), /different effect/);
  assert.equal(get(simulate(after, { type: "effect.remove", clipId: "a", effectIndex: 1, matchName: "blur" }), "a").effects!.length, 1);
  assert.equal(inverseOf({ type: "effect.remove", clipId: "a", effectIndex: 1 }, after), null);
  assert.equal(describeOperation(add, before, (m) => (m === "blur" ? "Gaussian Blur" : undefined)), 'Add the effect "Gaussian Blur" to "a" on V1');

  // The real effect arrives with settings the prediction could not know; that is not a mismatch.
  const actual = structuredClone(after);
  actual.videoTracks[0]!.clips[0]!.effects![1] = { matchName: "blur", name: "Gaussian Blur", intrinsic: false, params: [{ index: 0, name: "Blurriness", type: "number", value: 0, keyframes: [] }] };
  assert.deepEqual(verify(add, after, actual), []);
  assert.match(verify(add, after, before).join(" "), /has 1 effect, expected 2/);
  actual.videoTracks[0]!.clips[0]!.effects![1]!.matchName = "crop";
  assert.match(verify(add, after, actual).join(" "), /Effect 2 is/);

  // A setting of an effect added in the same edit cannot be set yet.
  const plan = checkPlan(before, [
    { id: "1", operation: add, dependsOn: [] },
    { id: "2", operation: { type: "effect.setParam", clipId: "a", effectIndex: 1, paramIndex: 0, value: 5 }, dependsOn: ["1"] },
  ]);
  assert.match(plan.issues["2"]!, /not known yet/);
});

test("settings: the value must fit the setting's kind and limits", () => {
  const before = sequence();
  const set = (paramIndex: number, value: unknown) => simulate(before, op({ type: "effect.setParam", clipId: "a", effectIndex: 0, paramIndex, value }));
  assert.equal(scale(set(1, 150)).value, 150);
  assert.deepEqual(get(set(0, [0.2, 0.8]), "a").effects![0]!.params[0]!.value, [0.2, 0.8]);
  assert.equal(get(set(3, false), "a").effects![0]!.params[3]!.value, false);
  assert.equal(get(set(4, "#ff0080"), "a").effects![0]!.params[4]!.value, "#ff0080");
  assert.throws(() => set(1, 20000), /cannot be more than 10000/);
  assert.throws(() => set(1, -1), /cannot be less than 0/);
  assert.throws(() => set(1, [1, 2]), /is a number/);
  assert.throws(() => set(0, 5), /two numbers/);
  assert.throws(() => set(3, 1), /true or false/);
  assert.throws(() => set(4, "red"), /#rrggbb/);
  assert.throws(() => set(2, 1), /cannot change/);
  assert.throws(() => set(9, 1), /no parameter number 9/);
  assert.throws(() => simulate(before, { type: "effect.setParam", clipId: "a", effectIndex: 3, paramIndex: 0, value: 1 }), /no effect number 3/);

  const change: Operation = { type: "effect.setParam", clipId: "a", effectIndex: 0, paramIndex: 1, value: 150 };
  assert.deepEqual(inverseOf(change, before), { ...change, value: 100 });
  assert.deepEqual(verify(change, set(1, 150), set(1, 150)), []);
  assert.match(verify(change, set(1, 150), before).join(" "), /"Scale" of "Motion" is 100, expected 150/);
  assert.equal(describeOperation(change, before), 'Set Motion › Scale of "a" on V1 to 150 (was 100)');
});

test("keyframes: replace the whole list, are sampled for easing, stay inside the clip, and undo exactly", () => {
  const before = sequence();
  const animate = op({ type: "effect.setKeyframes", clipId: "a", effectIndex: 0, paramIndex: 1, keyframes: [{ time: 2, value: 120, ease: "linear" }, { time: 1, value: 100, ease: "easeOut" }] });
  const after = simulate(before, animate);
  const keys = scale(after).keyframes;
  assert.equal(keys.length, 16, "given out of order, sorted, and the eased second sampled");
  assert.deepEqual([keys[0]!.time, keys[0]!.value, keys[15]!.time, keys[15]!.value], [1, 100, 2, 120]);
  assert.equal(scale(after).value, 100, "the fixed value is kept for when the keyframes are cleared");
  assert.deepEqual(verify(animate, after, after), []);
  assert.match(verify(animate, after, before).join(" "), /has 0 keyframes, expected 16/);
  const nudged = structuredClone(after);
  scale(nudged).keyframes[7]!.value = 0;
  assert.match(verify(animate, after, nudged).join(" "), /keyframe 8 is not where or what was asked for/);

  assert.deepEqual(inverseOf(animate, before), { ...animate, keyframes: [] }, "undo clears them");
  const again = op({ type: "effect.setKeyframes", clipId: "a", effectIndex: 0, paramIndex: 1, keyframes: [{ time: 5, value: 50 }] });
  const restored = simulate(simulate(after, again), inverseOf(again, after)!);
  assert.deepEqual(scale(restored).keyframes, keys, "undoing a replacement brings back every sampled keyframe");
  assert.equal(describeOperation(animate, before), 'Animate Motion › Scale of "a" on V1 from 100 at 00:00:01:00 to 120 at 00:00:02:00');

  const bad = (keyframes: unknown, paramIndex = 1) => () => simulate(before, op({ type: "effect.setKeyframes", clipId: "a", effectIndex: 0, paramIndex, keyframes }));
  assert.throws(bad([{ time: 11, value: 1 }]), /outside the clip/);
  assert.throws(bad([{ time: 1, value: 1 }, { time: 1, value: 2 }]), /same time/);
  assert.throws(bad([{ time: 1, value: [1, 2] }]), /is a number/);
  assert.throws(bad([{ time: 1, value: 1 }], 3), /cannot be animated/);
  assert.throws(() => simulate(after, { type: "effect.setParam", clipId: "a", effectIndex: 0, paramIndex: 1, value: 90 }), /animated with keyframes/);

  const bezier = structuredClone(after);
  scale(bezier).keyframes[0]!.interpolation = "bezier";
  assert.equal(inverseOf(again, bezier), null, "a curve whose handles cannot be read is restored from the checkpoint instead");
});

test("keyframes travel with a clip that moves", () => {
  const animated = simulate(sequence(), op({ type: "effect.setKeyframes", clipId: "b", effectIndex: 0, paramIndex: 1, keyframes: [{ time: 12, value: 1 }, { time: 15, value: 2 }] }));
  const moved = simulate(animated, { type: "clip.move", clipId: "b", start: 20 });
  assert.deepEqual(scale(moved, "b").keyframes.map((k) => k.time), [22, 25]);
});

test("transitions: one at each end of a clip, no longer than the clip, reversible", () => {
  const before = sequence();
  const add: Operation = { type: "transition.add", clipId: "a", edge: "end", matchName: "dissolve", duration: 1 };
  const after = simulate(before, add);
  assert.deepEqual(get(after, "a").transitionOut, { matchName: "dissolve", name: "dissolve", duration: 1 });
  assert.equal(get(after, "a").transitionIn, undefined);
  assert.deepEqual(inverseOf(add, before), { type: "transition.remove", clipId: "a", edge: "end" });
  assert.deepEqual(inverseOf({ type: "transition.remove", clipId: "a", edge: "end" }, after), add);
  assert.throws(() => simulate(after, add), /already a transition at the end/);
  assert.throws(() => simulate(before, { ...add, duration: 11 }), /longer than the clip/);
  assert.throws(() => simulate(before, { ...add, duration: 0 }), /at least one frame/);
  assert.equal(get(simulate(before, { ...add, clipId: "x" }), "x").transitionOut!.matchName, add.matchName);
  assert.throws(() => simulate(before, { type: "transition.remove", clipId: "a", edge: "start" }), /no transition at the start/);

  const named = structuredClone(after);
  named.videoTracks[0]!.clips[0]!.transitionOut!.name = "Cross Dissolve";
  assert.deepEqual(verify(add, after, named), [], "the display name comes from Premiere and is not compared");
  assert.match(verify(add, after, before).join(" "), /no transition at the end/);
  named.videoTracks[0]!.clips[0]!.transitionOut!.duration = 2;
  assert.match(verify(add, after, named).join(" "), /lasts 2\.00 s, expected 1\.00 s/);
  assert.match(verify({ type: "transition.remove", clipId: "a", edge: "end" }, before, after).join(" "), /was not expected/);
});

// ---------- graphics ----------

test("placing a graphic adds a clip of its length on a free stretch of a video track, and is checked by position", () => {
  const before = sequence();
  const track = before.videoTracks[0]!;
  const free = track.clips.reduce((end, c) => Math.max(end, c.end), 0) + 5;
  const place = { type: "graphic.place" as const, graphicId: "gfx-0123456789abcdef", trackIndex: track.index, start: free, file: "C:\\data\\graphics\\gfx-0123456789abcdef\\graphic.mov", name: "Counter", duration: 4 };
  const after = simulate(before, place);
  const added = after.videoTracks[0]!.clips.find((c) => c.name === "Counter")!;
  assert.deepEqual([added.start, added.end, added.sourceIn, added.sourceOut, added.kind, added.mediaPath], [free, free + 4, 0, 4, "graphic", place.file]);
  assert.equal(after.duration, free + 4);
  assert.equal(inverseOf(place, before), null, "put back from the checkpoint");
  assert.match(describeOperation(place, before), /^Put the graphic "Counter" on .* \(4 s\)$/);

  assert.throws(() => simulate(before, { ...place, file: undefined }), /not known/, "an operation the bridge did not fill in cannot run");
  assert.throws(() => simulate(before, { ...place, trackIndex: 150 }), /no video track 151/);
  assert.throws(() => simulate(before, { ...place, start: track.clips[0]!.start }), /overlap/);
  assert.equal(OperationSchema.safeParse({ ...place, graphicId: "../../x" }).success, false);

  // Premiere gives the new clip its own id; it is recognised by where it is
  const real = structuredClone(after);
  real.videoTracks[0]!.clips.find((c) => c.name === "Counter")!.id = "premiere-77";
  assert.deepEqual(verify(place, after, real, "premiere-77"), []);
  assert.match(verify(place, after, before)[0]!, /no new clip at/);
  real.videoTracks[0]!.clips.find((c) => c.name === "Counter")!.end = free + 2;
  assert.match(verify(place, after, real)[0]!, /^End is /);

  const remove = { type: "graphic.remove" as const, clipId: added.id };
  assert.equal(simulate(after, remove).videoTracks[0]!.clips.some((c) => c.id === added.id), false);
  assert.deepEqual(verify(remove, simulate(after, remove), after), ["The clip is still on the timeline."]);
  assert.equal(DESTRUCTIVE.has("graphic.remove"), false);
});

// ---------- assets ----------

test("placing an asset puts a sound on an audio track or a picture on a video track, and is checked by position", () => {
  const before = sequence();
  const audio = before.audioTracks[0]!;
  const free = audio.clips.reduce((end, c) => Math.max(end, c.end), 0) + 5;
  const sound = { type: "asset.place" as const, assetId: "ast-0123456789abcdef", trackIndex: audio.index, start: free, duration: 0.5, file: "C:\\data\\library\\files\\ast-0123456789abcdef.mp3", name: "Pop", mediaKind: "audio" as const };
  const after = simulate(before, sound);
  const added = after.audioTracks[0]!.clips.find((c) => c.name === "Pop")!;
  assert.deepEqual([added.start, added.end, added.sourceIn, added.sourceOut, added.kind, added.mediaPath], [free, free + 0.5, 0, 0.5, "audio", sound.file]);
  assert.equal(after.videoTracks.some((t) => t.clips.some((c) => c.name === "Pop")), false);
  assert.equal(inverseOf(sound, before), null, "put back from the checkpoint");
  assert.match(describeOperation(sound, before), /^Put "Pop" from the library on .* \(0\.5 s\)$/);
  assert.equal(DESTRUCTIVE.has("asset.place"), false);

  assert.throws(() => simulate(before, { ...sound, file: undefined }), /not in the library/, "an operation the bridge did not fill in cannot run");
  assert.throws(() => simulate(before, { ...sound, mediaKind: undefined }), /not in the library/);
  assert.throws(() => simulate(before, { ...sound, trackIndex: 150 }), /no audio track 151\. A sound goes on an audio track/);
  assert.throws(() => simulate(before, { ...sound, start: audio.clips[0]!.start }), /overlap/);
  assert.equal(OperationSchema.safeParse({ ...sound, assetId: "../../x" }).success, false);
  assert.equal(OperationSchema.safeParse({ ...sound, mediaKind: "program" }).success, false);

  const video = before.videoTracks[0]!;
  const room = video.clips.reduce((end, c) => Math.max(end, c.end), 0) + 5;
  const picture = { ...sound, name: "Badge", mediaKind: "image" as const, trackIndex: video.index, start: room, duration: 3 };
  const shown = simulate(before, picture).videoTracks[0]!.clips.find((c) => c.name === "Badge")!;
  assert.deepEqual([shown.start, shown.end, shown.kind], [room, room + 3, "video"]);
  assert.throws(() => simulate(before, { ...picture, trackIndex: 150 }), /no video track 151\. A picture or video goes on a video track/);

  // Premiere gives the new clip its own id; it is recognised by where it is, on the right kind of track
  const real = structuredClone(after);
  real.audioTracks[0]!.clips.find((c) => c.name === "Pop")!.id = "premiere-78";
  assert.deepEqual(verify(sound, after, real, "premiere-78"), []);
  assert.match(verify(sound, after, before)[0]!, /no new clip at/);
});
