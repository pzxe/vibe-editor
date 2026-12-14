// Runs approved plans through the real executor session and the real-Premiere adapter, against
// the stand-in in fake-premiere.ts. What a pass means, and does not mean, is explained there:
// these tests are about the adapter's own logic, not about Premiere.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ExecutorSession } from "@vibe/executor-core";
import { serverMessage } from "@vibe/protocol";
import type { ClientMessage, ExecutionReport, Operation, ProjectSnapshot, SequenceSnapshot } from "@vibe/protocol";
import { UxpPremiereAdapter, probeFeatures } from "../src/adapter.ts";
import { FakePremiere } from "./fake-premiere.ts";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function harness(setup: (world: FakePremiere) => void = () => {}) {
  const world = new FakePremiere();
  world.open("Main");
  world.clip("video", 0, "A.mp4", 0, 10, 2);
  world.clip("video", 0, "B.mp4", 10, 20);
  world.clip("video", 0, "C.mp4", 20, 30);
  world.clip("audio", 0, "A.mp4", 0, 10, 2);
  world.active!.track("video", 1);
  world.active!.markers.push({ name: "Intro", type: "Comment", start: 1, duration: 0 });
  setup(world);

  const adapter = new UxpPremiereAdapter(world.api(), { premiere: "26.5.1", uxp: "8.1" });
  await adapter.prepare();
  const sent: ClientMessage[] = [];
  const session = new ExecutorSession({ adapter, send: (message) => (sent.push(message), true), playheadPollMs: 1_000_000 });
  session.onConnected();

  const snapshots = () => sent.filter((m) => m.type === "executor.snapshot").map((m) => (m.payload as { snapshot: ProjectSnapshot }).snapshot);
  const fresh = async (after = 0): Promise<ProjectSnapshot> => {
    for (let i = 0; i < 400; i++) {
      const all = snapshots();
      if (all.length > after) {
        await sleep(5);
        return snapshots().at(-1)!;
      }
      await sleep(5);
    }
    throw new Error("no snapshot arrived");
  };
  let count = 0;
  let current = await fresh();

  return {
    world,
    adapter,
    session,
    sequence: (): SequenceSnapshot => current.sequence!,
    clip: (name: string, kind: "video" | "audio" = "video", nth = 0) => {
      const tracks = kind === "video" ? current.sequence!.videoTracks : current.sequence!.audioTracks;
      const found = tracks.flatMap((t) => t.clips).filter((c) => c.name === name)[nth];
      assert.ok(found, `clip ${name} not in the snapshot`);
      return found;
    },
    /** Runs one plan and waits for the snapshot that follows it. */
    async run(operations: Operation[], options: { by?: "person" | "policy"; checkpoint?: boolean } = {}): Promise<ExecutionReport> {
      const before = snapshots().length;
      const commandId = `cmd-${++count}`;
      const steps = operations.map((operation, i) => ({ id: `op-${i + 1}`, operation }));
      await session.onMessage(
        serverMessage("executor.command", {
          commandId,
          command: { name: "plan.execute", planId: `plan-${count}`, baseVersion: current.version, approval: { approvedAt: new Date().toISOString(), by: options.by ?? "person", operationIds: steps.map((s) => s.id) }, checkpoint: options.checkpoint ?? false, checkpointLabel: "test", internal: true, operations: steps },
        }),
      );
      const result = sent.find((m) => m.type === "executor.result" && m.payload.commandId === commandId);
      assert.ok(result && result.type === "executor.result");
      if (!result.payload.ok) throw new Error(result.payload.error);
      current = await fresh(before);
      return result.payload.data as ExecutionReport;
    },
    async restore(checkpointId: string): Promise<void> {
      const before = snapshots().length;
      await session.onMessage(serverMessage("executor.command", { commandId: `cmd-${++count}`, command: { name: "checkpoint.restore", checkpointId } }));
      current = await fresh(before);
    },
    stop: () => session.stop(),
  };
}

/** Every step ran and what Premiere (here: the stand-in) reports afterwards matches the prediction. */
function assertVerified(report: ExecutionReport): void {
  for (const result of report.results) {
    assert.equal(result.status, "done", `${result.operationId}: ${result.error}`);
    assert.deepEqual(result.mismatches, [], result.operationId);
    assert.equal(result.verified, true, result.operationId);
  }
}

test("reads tracks, clips, effects and markers", async () => {
  const h = await harness((world) => {
    world.active!.video[0]!.items[0]!.components.push(new (world.active!.video[0]!.items[0]!.components[0]!.constructor as any)("AE.ADBE Lumetri", "Lumetri Color", []));
  });
  try {
    const sequence = h.sequence();
    assert.equal(sequence.name, "Main");
    assert.equal(sequence.frameRate, 30);
    assert.equal(sequence.videoTracks.length, 2);
    assert.deepEqual(sequence.videoTracks[0]!.clips.map((c) => [c.name, c.start, c.end, c.sourceIn]), [["A.mp4", 0, 10, 2], ["B.mp4", 10, 20, 0], ["C.mp4", 20, 30, 0]]);
    assert.equal(sequence.markers[0]!.name, "Intro");
    const a = h.clip("A.mp4");
    assert.equal(a.mediaPath, "C:\\footage\\A.mp4");
    assert.deepEqual(a.effects!.map((e) => [e.matchName, e.intrinsic]), [["AE.ADBE Motion", true], ["AE.ADBE Opacity", true], ["AE.ADBE Lumetri", false]]);
    assert.deepEqual(a.effects![0]!.params.map((p) => [p.name, p.type, p.value]), [["Position", "point", [0.5, 0.5]], ["Scale", "number", 100]]);
    assert.equal(h.clip("A.mp4", "audio").kind, "audio");
  } finally {
    h.stop();
  }
});

test("reports what this Premiere can do, and nothing on a version without transactions", async () => {
  const world = new FakePremiere();
  const adapter = new UxpPremiereAdapter(world.api(), { premiere: "26.5.1" });
  await adapter.prepare();
  const capabilities = adapter.capabilities();
  assert.equal(capabilities.simulated, false);
  assert.equal(capabilities.features["plan.execute"], true);
  assert.equal(capabilities.features["clip.speed"], false);
  assert.equal(capabilities.features["captions.write"], false);
  assert.deepEqual(capabilities.catalog!.effects[0], { matchName: "AE.ADBE Gaussian Blur 2", name: "Gaussian Blur" });
  assert.equal(capabilities.catalog!.transitions.length, 2);
  const old = probeFeatures(world.api(), "25.6.0");
  assert.equal(old["plan.execute"], false);
  assert.equal(old["clip.move"], false);
  assert.equal(old["sequence.read"], true);
});

test("moves a clip along its track and to another track", async () => {
  const h = await harness();
  try {
    const c = h.clip("C.mp4");
    assertVerified(await h.run([{ type: "clip.move", clipId: c.id, start: 40 }]));
    assert.deepEqual([h.clip("C.mp4").start, h.clip("C.mp4").end], [40, 50]);
    assert.notEqual(h.clip("C.mp4").id, c.id);

    assertVerified(await h.run([{ type: "clip.move", clipId: h.clip("C.mp4").id, start: 5, trackIndex: 1 }]));
    assert.deepEqual(h.sequence().videoTracks[1]!.clips.map((x) => [x.name, x.start, x.end]), [["C.mp4", 5, 15]]);
    assert.equal(h.sequence().videoTracks[0]!.clips.length, 2);
    assert.equal(h.clip("C.mp4").effects!.length, 2, "the copy keeps the clip's effects");
    assert.equal(h.world.undoLabels.at(-1), "Vibe: move clip to another track");
  } finally {
    h.stop();
  }
});

test("trims both edges; the frames stay where they are", async () => {
  const h = await harness();
  try {
    assertVerified(await h.run([{ type: "clip.trim", clipId: h.clip("A.mp4").id, start: 1, end: 8 }]));
    const a = h.clip("A.mp4");
    assert.deepEqual([a.start, a.end, a.sourceIn, a.sourceOut], [1, 8, 3, 10]);
    // growing back out again, tail first
    assertVerified(await h.run([{ type: "clip.trim", clipId: a.id, start: 0, end: 10 }]));
    assert.deepEqual([h.clip("A.mp4").sourceIn, h.clip("A.mp4").sourceOut], [2, 12]);
  } finally {
    h.stop();
  }
});

test("cuts a clip in two, tightly packed between its neighbours, and keeps working with the first piece", async () => {
  const h = await harness();
  try {
    const b = h.clip("B.mp4");
    // the same plan goes on to use the clip it just cut, by the id it had before
    assertVerified(await h.run([{ type: "clip.split", clipId: b.id, at: 13 }, { type: "clip.rename", clipId: b.id, name: "B first" }]));
    const pieces = h.sequence().videoTracks[0]!.clips;
    assert.deepEqual(pieces.map((c) => [c.name, c.start, c.end, c.sourceIn, c.sourceOut]), [["A.mp4", 0, 10, 2, 12], ["B first", 10, 13, 0, 3], ["B.mp4", 13, 20, 3, 10], ["C.mp4", 20, 30, 0, 10]]);
    assert.equal(h.sequence().duration, 30, "nothing is left behind after the end of the sequence");
    assert.equal(pieces[2]!.effects!.length, 2);
    assert.deepEqual(h.world.undoLabels.slice(0, 2), ["Vibe: cut clip (copy)", "Vibe: cut clip"]);
  } finally {
    h.stop();
  }
});

test("removes, disables, renames and mutes", async () => {
  const h = await harness();
  try {
    assertVerified(
      await h.run([
        { type: "clip.remove", clipId: h.clip("B.mp4").id },
        { type: "clip.setDisabled", clipId: h.clip("A.mp4").id, disabled: true },
        { type: "clip.rename", clipId: h.clip("C.mp4").id, name: "Ending" },
        { type: "track.setMuted", trackKind: "audio", trackIndex: 0, muted: true },
      ]),
    );
    assert.deepEqual(h.sequence().videoTracks[0]!.clips.map((c) => [c.name, c.disabled]), [["A.mp4", true], ["Ending", false]]);
    assert.equal(h.sequence().audioTracks[0]!.muted, true);
    assert.equal(h.sequence().audioTracks[0]!.clips.length, 1, "removing a video clip leaves the audio clip alone");
  } finally {
    h.stop();
  }
});

test("a removal applied without the person's confirmation is refused before anything changes", async () => {
  const h = await harness();
  try {
    await assert.rejects(h.run([{ type: "clip.remove", clipId: h.clip("B.mp4").id }], { by: "policy", checkpoint: true }), /confirmation/);
    assert.equal(h.world.undoLabels.length, 0);
    assert.equal(h.world.active!.video[0]!.items.length, 3);
  } finally {
    h.stop();
  }
});

test("adds an effect, sets it, keyframes it, and takes it off again", async () => {
  const h = await harness();
  try {
    assertVerified(await h.run([{ type: "effect.add", clipId: h.clip("A.mp4").id, matchName: "AE.ADBE Gaussian Blur 2" }]));
    let blur = h.clip("A.mp4").effects![2]!;
    assert.deepEqual([blur.name, blur.intrinsic, blur.params.map((p) => p.type)], ["Gaussian Blur", false, ["number", "boolean"]]);

    assertVerified(
      await h.run([
        { type: "effect.setParam", clipId: h.clip("A.mp4").id, effectIndex: 2, paramIndex: 0, value: 40 },
        { type: "effect.setParam", clipId: h.clip("A.mp4").id, effectIndex: 2, paramIndex: 1, value: true },
        { type: "effect.setParam", clipId: h.clip("A.mp4").id, effectIndex: 0, paramIndex: 0, value: [0.25, 0.75] },
      ]),
    );
    blur = h.clip("A.mp4").effects![2]!;
    assert.deepEqual(blur.params.map((p) => p.value), [40, true]);
    assert.deepEqual(h.clip("A.mp4").effects![0]!.params[0]!.value, [0.25, 0.75]);

    // Scale from 100 to 120 with easing between timeline seconds 2 and 4, then held.
    assertVerified(
      await h.run([
        {
          type: "effect.setKeyframes",
          clipId: h.clip("A.mp4").id,
          effectIndex: 0,
          paramIndex: 1,
          keyframes: [
            { time: 2, value: 100, ease: "easeInOut" },
            { time: 4, value: 120, ease: "hold" },
          ],
        },
      ]),
    );
    const scale = h.clip("A.mp4").effects![0]!.params[1]!;
    assert.ok(scale.keyframes.length > 2, "easing is sampled into extra keyframes");
    assert.deepEqual([scale.keyframes[0]!.time, scale.keyframes.at(-1)!.time, scale.keyframes.at(-1)!.interpolation], [2, 4, "hold"]);
    // in the stand-in, keyframes sit in source time: the clip starts at 0 showing source second 2
    assert.equal(h.world.active!.video[0]!.items[0]!.components[0]!.params[1]!.keys[0]!.at / 254016000000, 4);

    assertVerified(
      await h.run([
        { type: "effect.setKeyframes", clipId: h.clip("A.mp4").id, effectIndex: 0, paramIndex: 1, keyframes: [] },
        { type: "effect.remove", clipId: h.clip("A.mp4").id, effectIndex: 2, matchName: "AE.ADBE Gaussian Blur 2" },
      ]),
    );
    assert.equal(h.clip("A.mp4").effects!.length, 2);
    assert.equal(h.clip("A.mp4").effects![0]!.params[1]!.keyframes.length, 0);
  } finally {
    h.stop();
  }
});

test("colours and unknown effects are refused with a reason, not guessed", async () => {
  const h = await harness();
  try {
    assertVerified(await h.run([{ type: "effect.add", clipId: h.clip("A.mp4").id, matchName: "AE.ADBE Lumetri" }]));
    const tint = h.clip("A.mp4").effects![2]!.params[1]!;
    assert.deepEqual([tint.name, tint.type, tint.value], ["Tint Colour", "other", null]);
    const report = await h.run([{ type: "effect.setParam", clipId: h.clip("A.mp4").id, effectIndex: 2, paramIndex: 1, value: "#ff0000" }]);
    assert.equal(report.results[0]!.status, "failed");
    assert.match(report.results[0]!.error!, /cannot change/);
  } finally {
    h.stop();
  }
});

test("adds and removes a transition on one edge of a clip", async () => {
  const h = await harness();
  try {
    assertVerified(await h.run([{ type: "transition.add", clipId: h.clip("B.mp4").id, edge: "end", matchName: "AE.ADBE Cross Dissolve New", duration: 1 }]));
    assert.deepEqual(h.clip("B.mp4").transitionOut, { matchName: "AE.ADBE Cross Dissolve New", name: "ADBE Cross Dissolve New", duration: 1 });
    assert.equal(h.clip("B.mp4").transitionIn, undefined);
    assertVerified(await h.run([{ type: "transition.remove", clipId: h.clip("B.mp4").id, edge: "end" }]));
    assert.equal(h.clip("B.mp4").transitionOut, undefined);
  } finally {
    h.stop();
  }
});

test("places a rendered graphic, a sound, a picture and a video without covering anything", async () => {
  const h = await harness((world) => {
    world.durations["C:\\vibe\\title.mov"] = 4;
    world.durations["C:\\vibe\\pop.wav"] = 5;
    world.durations["C:\\vibe\\broll.mp4"] = 6;
  });
  try {
    assertVerified(
      await h.run([
        { type: "graphic.place", graphicId: "gfx-abc123", trackIndex: 1, start: 2, file: "C:\\vibe\\title.mov", name: "Title", duration: 4 },
        { type: "asset.place", assetId: "ast-abc123", trackIndex: 0, start: 12, file: "C:\\vibe\\pop.wav", name: "Pop", mediaKind: "audio", duration: 2 },
        { type: "asset.place", assetId: "ast-abc124", trackIndex: 1, start: 10, file: "C:\\vibe\\photo.png", name: "Photo", mediaKind: "image", duration: 3 },
      ]),
    );
    const v2 = h.sequence().videoTracks[1]!.clips;
    assert.deepEqual(v2.map((c) => [c.name, c.start, c.end, c.mediaPath]), [["title.mov", 2, 6, "C:\\vibe\\title.mov"], ["photo.png", 10, 13, "C:\\vibe\\photo.png"]]);
    assert.deepEqual(h.sequence().audioTracks[0]!.clips.map((c) => [c.name, c.start, c.end]), [["A.mp4", 0, 10], ["pop.wav", 12, 14]]);
    // title.mov carries sound too: it went to a track that was empty there, not over A.mp4's audio
    assert.deepEqual(h.sequence().audioTracks[1]!.clips.map((c) => [c.name, c.start]), [["title.mov", 2]]);
    const bin = h.world.root.find((entry) => "children" in entry);
    assert.ok(bin && "children" in bin && bin.name === "Vibe Editor");
    assert.equal(bin.children.length, 3);

    // the same file again is not imported a second time
    assertVerified(await h.run([{ type: "graphic.place", graphicId: "gfx-abc123", trackIndex: 1, start: 20, file: "C:\\vibe\\title.mov", name: "Title", duration: 4 }]));
    assert.equal(bin.children.length, 3);

    assertVerified(await h.run([{ type: "graphic.remove", clipId: h.clip("title.mov", "video", 1).id }]));
    assert.equal(h.sequence().videoTracks[1]!.clips.length, 2);
  } finally {
    h.stop();
  }
});

test("adds and removes markers", async () => {
  const h = await harness();
  try {
    assertVerified(await h.run([{ type: "marker.add", name: "Beat", start: 4.5, duration: 0, markerType: "Comment" }, { type: "marker.remove", name: "Intro", start: 1 }]));
    assert.deepEqual(h.sequence().markers.map((m) => [m.name, m.start]), [["Beat", 4.5]]);
  } finally {
    h.stop();
  }
});

test("a checkpoint is a copy of the sequence; going back opens a fresh copy and keeps the checkpoint", async () => {
  const h = await harness();
  try {
    const original = h.world.active!;
    const report = await h.run([{ type: "clip.move", clipId: h.clip("C.mp4").id, start: 50 }], { by: "policy", checkpoint: true });
    assertVerified(report);
    assert.ok(report.checkpoint);
    assert.equal(report.checkpoint.name, "Main · checkpoint · test");
    assert.equal(h.world.sequences.length, 2);
    assert.equal(h.world.active, original, "making the checkpoint does not switch sequences");
    assert.equal(h.sequence().id, original.id);

    await h.restore(report.checkpoint.id);
    assert.equal(h.world.sequences.length, 3);
    assert.equal(h.sequence().name, "Main (restored)");
    assert.deepEqual(h.sequence().videoTracks[0]!.clips.map((c) => c.start), [0, 10, 20]);
    assert.equal(original.video[0]!.items.at(-1)!.start / 254016000000, 50, "the edited sequence is left as it was");
    assert.ok(h.world.sequences.some((s) => s.id === report.checkpoint!.id), "the checkpoint is still there");
  } finally {
    h.stop();
  }
});

test("every change is a named step in Premiere's undo list", async () => {
  const h = await harness();
  try {
    await h.run([{ type: "clip.trim", clipId: h.clip("A.mp4").id, start: 0, end: 5 }, { type: "marker.add", name: "X", start: 2, duration: 0, markerType: "Comment" }], { checkpoint: true });
    assert.deepEqual(h.world.undoLabels, ["Vibe: save checkpoint", "Vibe: name checkpoint", "Vibe: trim clip", "Vibe: add marker"]);
  } finally {
    h.stop();
  }
});

test("navigation: playhead and selection", async () => {
  const h = await harness();
  try {
    await h.adapter.setPlayhead(12.5);
    assert.equal(await h.adapter.getPlayhead(), 12.5);
    await h.adapter.setSelection([h.clip("B.mp4").id]);
    assert.deepEqual(h.world.active!.video[0]!.items.map((i) => i.selected), [false, true, false]);
    await assert.rejects(h.adapter.setSelection(["V0:1:2"]), /no longer on the timeline/);
  } finally {
    h.stop();
  }
});

test("Premiere's own events reach the listener until it unsubscribes", async () => {
  const world = new FakePremiere();
  const adapter = new UxpPremiereAdapter(world.api(), { premiere: "26.5.1" });
  let calls = 0;
  const off = adapter.onChange(() => calls++);
  world.emit("seq.selection");
  world.emit("op.effectDrop");
  off();
  world.emit("seq.selection");
  assert.equal(calls, 2);
});

test("with nothing open there is no sequence and edits are refused", async () => {
  const world = new FakePremiere();
  const adapter = new UxpPremiereAdapter(world.api(), { premiere: "26.5.1" });
  assert.deepEqual(await adapter.readSnapshot(), { project: { name: "Fake Project" }, sequence: null });
  await assert.rejects(adapter.apply({ type: "marker.add", name: "X", start: 0, duration: 0, markerType: "Comment" }), /No sequence is open/);
});

test("a Premiere that refuses to answer is reported with its own words, not as an empty one", async () => {
  const world = new FakePremiere();
  const api = world.api();
  const open = api.Project.getActiveProject;
  api.Project.getActiveProject = () => Promise.reject(new Error("host is busy"));
  const adapter = new UxpPremiereAdapter(api, { premiere: "26.5.1" });
  await assert.rejects(adapter.readSnapshot(), /open project failed: host is busy/);

  const sent: Array<{ type: string; payload: unknown }> = [];
  const session = new ExecutorSession({ adapter, send: (message) => (sent.push(message), true), debounceMs: 5 });
  session.onConnected();
  await new Promise((r) => setTimeout(r, 50));
  session.stop();
  assert.ok(sent.some((message) => message.type === "executor.trouble" && /host is busy/.test(JSON.stringify(message.payload))));
  assert.ok(!sent.some((message) => message.type === "executor.snapshot"));
  api.Project.getActiveProject = open;
  assert.equal((await adapter.readSnapshot()).project.name, "Fake Project");
});
