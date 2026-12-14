// Long timelines: what Claude is given to read stays bounded, every clip can still be reached,
// and checking a long change stays fast.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPlan, simulate } from "@vibe/protocol";
import type { Capabilities, Clip, ProjectSnapshot, SequenceSnapshot } from "@vibe/protocol";
import { ContextStore } from "../src/context/store.ts";
import { describeTimeline, MAX_CLIPS_PER_READ } from "../src/engines/tools.ts";

const CAPABILITIES: Capabilities = { simulated: true, features: { "sequence.read": true, "plan.execute": true } };
const MOTION = { matchName: "AE.ADBE Motion", name: "Motion", intrinsic: true, params: [{ index: 1, name: "Scale", type: "number" as const, value: 100, keyframes: [] }] };

function long(clipsPerTrack: number): SequenceSnapshot {
  const clip = (track: string, i: number, kind: "video" | "audio"): Clip => ({ id: `${track}-${i}`, name: `Interview take ${i}.mp4`, start: i * 4, end: i * 4 + 4, sourceIn: 10, sourceOut: 14, speed: 1, reversed: false, disabled: false, selected: false, kind, mediaPath: `D:\\Footage\\Interview take ${i}.mp4`, effects: kind === "video" ? [MOTION] : [] }) as Clip;
  const track = (name: string, index: number, kind: "video" | "audio") => ({ index, name, muted: false, clips: Array.from({ length: clipsPerTrack }, (_, i) => clip(name, i, kind)) });
  return { id: "s", name: "Long", frameRate: 25, width: 1920, height: 1080, duration: clipsPerTrack * 4, markers: Array.from({ length: 1000 }, (_, i) => ({ name: `M${i}`, start: i * 5, duration: 0, type: "Comment" })), videoTracks: [track("V1", 0, "video"), track("V2", 1, "video")], audioTracks: [track("A1", 0, "audio"), track("A2", 1, "audio")] } as SequenceSnapshot;
}
function world(sequence: SequenceSnapshot, playhead = 0) {
  const context = new ContextStore();
  context.accept({ version: 1, takenAt: new Date().toISOString(), project: { name: "P" }, sequence } as ProjectSnapshot);
  context.playheadSeconds = playhead;
  const read = (range: { fromSeconds?: number; toSeconds?: number } = {}) => {
    const result = describeTimeline({ context, capabilities: () => CAPABILITIES, graphics: null, assets: null }, range);
    assert.equal(result.isError, false, result.text);
    return { text: result.text, body: JSON.parse(result.text) as { partial?: { totalClips: number; listedFromSeconds: number; listedToSeconds: number; note: string }; tracks: Array<{ name: string; clipsOnTrack?: number; clips: Array<{ clipId: string; start: number; end: number }> }>; markers: unknown[] } };
  };
  return { read, context };
}
const ids = (body: ReturnType<ReturnType<typeof world>["read"]>["body"]) => body.tracks.flatMap((t) => t.clips.map((c) => c.clipId));

test("a short timeline is listed whole, exactly as before", () => {
  const { read } = world(long(50));
  const { body } = read();
  assert.equal(body.partial, undefined);
  assert.equal(ids(body).length, 200);
  assert.equal(body.tracks[0]!.clipsOnTrack, undefined);
});

test("a 20,000-clip timeline is listed a stretch at a time, and paging reaches every clip exactly once", () => {
  const sequence = long(5000);
  const { read } = world(sequence, 0);
  const first = read();
  assert.ok(first.text.length < 120_000, `one read stays small (${first.text.length} characters)`);
  assert.equal(first.body.partial!.totalClips, 20_000);
  assert.deepEqual(first.body.tracks.map((t) => t.clipsOnTrack), [5000, 5000, 5000, 5000]);
  assert.ok(ids(first.body).length <= MAX_CLIPS_PER_READ);
  assert.match(first.body.partial!.note, /There are more clips after 400 seconds: call sequence_read with fromSeconds 400 to continue\./);
  assert.ok(first.body.markers.length <= 300);

  const seen = new Set<string>();
  let from = 0;
  let reads = 0;
  for (;;) {
    const { body } = read({ fromSeconds: from });
    reads++;
    for (const id of ids(body)) {
      assert.ok(!seen.has(id), `${id} was listed twice`);
      seen.add(id);
    }
    const next = /call sequence_read with fromSeconds ([\d.]+) to continue/.exec(body.partial!.note);
    if (!next) break;
    assert.ok(Number(next[1]) > from, "each read moves forward");
    from = Number(next[1]);
  }
  assert.equal(seen.size, 20_000);
  assert.equal(reads, 50);
});

test("with no stretch named, a long timeline is listed around the playhead, and a selected clip is always included", () => {
  const sequence = long(1000);
  sequence.videoTracks[0]!.clips[900]!.selected = true;
  const { read } = world(sequence, 2000);
  const { body } = read();
  assert.equal(body.partial!.listedFromSeconds, 1970);
  const listed = body.tracks[0]!.clips;
  assert.ok(listed.some((c) => c.clipId === "V1-900"), "the selected clip, far from the playhead");
  assert.ok(listed.filter((c) => c.clipId !== "V1-900").every((c) => c.end > 1970));
  // a named stretch on any timeline lists just that stretch
  const stretch = read({ fromSeconds: 40, toSeconds: 48 }).body;
  assert.deepEqual(stretch.tracks[1]!.clips.map((c) => c.clipId), ["V2-10", "V2-11"]);
  assert.equal(describeTimeline({ context: world(sequence).context, capabilities: () => CAPABILITIES, graphics: null, assets: null }, { fromSeconds: 50, toSeconds: 10 }).isError, true);
});

test("checking a 200-step change on a 20,000-clip timeline is fast, and never alters the timeline it was given", () => {
  const sequence = long(5000);
  const before = JSON.stringify(sequence.videoTracks[0]!.clips.slice(0, 3));
  const steps = Array.from({ length: 200 }, (_, i) => ({ id: `o${i}`, dependsOn: [], operation: i % 2 === 0 ? ({ type: "clip.setDisabled", clipId: `V1-${i}`, disabled: true } as const) : ({ type: "effect.setParam", clipId: `V1-${i}`, effectIndex: 0, paramIndex: 1, value: 150 } as const) }));
  const started = performance.now();
  const check = checkPlan(sequence, steps);
  const took = performance.now() - started;
  assert.deepEqual(check.issues, {});
  assert.ok(took < 2000, `took ${Math.round(took)} ms`);
  assert.equal(check.result.videoTracks[0]!.clips[0]!.disabled, true);
  assert.equal((check.result.videoTracks[0]!.clips[1]!.effects![0]!.params[0]!.value), 150);
  assert.equal(JSON.stringify(sequence.videoTracks[0]!.clips.slice(0, 3)), before, "the input is untouched, down to a clip's effect settings");

  // one operation at a time, too: cutting a clip leaves the original as it was
  const cut = simulate(sequence, { type: "clip.split", clipId: "V1-7", at: 30 });
  assert.equal(sequence.videoTracks[0]!.clips[7]!.end, 32);
  assert.equal(cut.videoTracks[0]!.clips.length, 5001);
  assert.throws(() => simulate(sequence, { type: "clip.move", clipId: "V1-7", start: 0 }), /overlap/);
  assert.equal(sequence.videoTracks[0]!.clips[7]!.start, 28);
});
