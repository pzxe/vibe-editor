// Runs approved plans through the real executor session, the CEP adapter and the real host.jsx,
// against the stand-in in fake-extendscript.js. As in adapter.test.ts, a pass is about our own
// logic, not about Premiere.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { ExecutorSession } from "@vibe/executor-core";
import { serverMessage } from "@vibe/protocol";
import type { ClientMessage, ExecutionReport, Operation, ProjectSnapshot } from "@vibe/protocol";
import { CepPremiereAdapter } from "../src/cep-adapter.ts";

const file = (name: string) => fs.readFileSync(new URL(name, import.meta.url), "utf8");
const hostScript = file("../cep/host.jsx");
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A script world with only what ExtendScript has: none of what JavaScript gained after 1999. */
function premiere(setup = "") {
  const world = vm.createContext({});
  vm.runInContext(`${file("./fake-extendscript.js")}; fake.open(); ${setup}`, world);
  vm.runInContext(
    `for (const name of ["indexOf","lastIndexOf","map","filter","forEach","some","every","reduce","find","includes","flat","flatMap"]) delete Array.prototype[name];
     for (const name of ["keys","entries","assign","values"]) delete Object[name];
     for (const name of ["trim","includes","startsWith","endsWith","padStart","repeat"]) delete String.prototype[name];
     delete globalThis.JSON; delete globalThis.Map; delete globalThis.Set; delete globalThis.Promise;`,
    world,
  );
  vm.runInContext(hostScript, world);
  return { run: (code: string) => vm.runInContext(code, world) as unknown };
}

async function harness(setup = "") {
  const world = premiere(setup);
  const adapter = new CepPremiereAdapter(async (name, ...args) => {
    const answer = JSON.parse(String(world.run(`VIBE.call(${JSON.stringify(name)}, ${JSON.stringify(args)})`))) as { ok: boolean; value: unknown; error: string };
    if (!answer.ok) throw new Error(answer.error);
    return answer.value;
  }, "26.5.1");
  await adapter.prepare();
  const sent: ClientMessage[] = [];
  const session = new ExecutorSession({ adapter, send: (message) => (sent.push(message), true), playheadPollMs: 1_000_000 });
  session.onConnected();
  const snapshots = () => sent.filter((m) => m.type === "executor.snapshot").map((m) => (m.payload as { snapshot: ProjectSnapshot }).snapshot);
  const fresh = async (after: number) => {
    for (let i = 0; i < 400 && snapshots().length <= after; i++) await sleep(5);
    assert.ok(snapshots().length > after, "no snapshot arrived");
    await sleep(5);
    return snapshots().at(-1)!;
  };
  let current = await fresh(0);
  let count = 0;
  return {
    world,
    adapter,
    stop: () => session.stop(),
    sequence: () => current.sequence!,
    clip(name: string, kind: "video" | "audio" = "video", nth = 0) {
      const found = (kind === "video" ? current.sequence!.videoTracks : current.sequence!.audioTracks).flatMap((t) => t.clips).filter((c) => c.name === name)[nth];
      assert.ok(found, `clip ${name} not in the snapshot`);
      return found;
    },
    layout: () => [...current.sequence!.videoTracks, ...current.sequence!.audioTracks].map((t) => t.clips.map((c) => `${c.name[0]}${Math.round(c.start * 100) / 100}-${Math.round(c.end * 100) / 100}@${Math.round(c.sourceIn * 100) / 100}`).join(" ")),
    async run(operations: Operation[], checkpoint = false, internal = true): Promise<ExecutionReport> {
      const before = snapshots().length;
      const commandId = `cmd-${++count}`;
      const steps = operations.map((operation, i) => ({ id: `op-${i + 1}`, operation }));
      await session.onMessage(serverMessage("executor.command", { commandId, command: { name: "plan.execute", planId: `p${count}`, baseVersion: current.version, approval: { approvedAt: new Date().toISOString(), by: "person", operationIds: steps.map((s) => s.id) }, checkpoint, checkpointLabel: "test", internal, operations: steps } }));
      const result = sent.find((m) => m.type === "executor.result" && m.payload.commandId === commandId);
      assert.ok(result && result.type === "executor.result");
      if (!result.payload.ok) throw new Error(result.payload.error);
      current = await fresh(before);
      return result.payload.data as ExecutionReport;
    },
    async restore(checkpointId: string) {
      const before = snapshots().length;
      await session.onMessage(serverMessage("executor.command", { commandId: `cmd-${++count}`, command: { name: "checkpoint.restore", checkpointId } }));
      current = await fresh(before);
    },
  };
}

function assertVerified(report: ExecutionReport): void {
  for (const result of report.results) {
    assert.equal(result.status, "done", `${result.operationId}: ${result.error}`);
    assert.deepEqual(result.mismatches, [], result.operationId);
  }
}

test("host.jsx uses no syntax ExtendScript lacks, and keeps the undocumented interface apart", () => {
  const code = hostScript.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").replace(/"(\\.|[^"\\])*"|'(\\.|[^'\\])*'/g, "''");
  assert.doesNotMatch(code, /=>|`|\b(let|const|class|async|await|of)\b\s|\?\.|\?\?|\.\.\./);
  assert.doesNotMatch(code, /system\.callSystem|\beval\b|\$\.evalFile|new File|new Folder|Socket/);
  // Only requests whose name says so may reach QE: the rest has to work with the switch off.
  const requests = hostScript.slice(hostScript.indexOf("var api = {")).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").split(/\r?\n    (?=\w+: function)/).slice(1);
  assert.ok(requests.length > 40, `${requests.length}`);
  for (const request of requests) if (!request.startsWith("inner_")) assert.doesNotMatch(request, /enableQE|\bqe\w*\b|\brazor\(|\bapi\.inner_/, request.slice(0, 40));
});

test("reads tracks, clips, effects and markers", async () => {
  const h = await harness(`app.project.activeSequence.v[0].items[1].list.push(new Component("AE.ADBE Tint", "T\\u00f6nung", [new Param("Map", 4278190080, true), new Param("Amount", 50)]));`);
  assert.deepEqual(h.layout(), ["A0-10@2 B10-20@2 C20-30@2", "", "", "A0-10@2 B10-20@2", "", ""]);
  assert.equal(h.sequence().frameRate, 25);
  assert.equal(h.clip("A.mp4").mediaPath, "C:\\v\\A.mp4");
  const [opacity, , tint] = h.clip("B.mp4").effects!;
  assert.equal(opacity!.intrinsic, true);
  assert.deepEqual([tint!.name, tint!.intrinsic, tint!.params.map((p) => [p.type, p.value])], ["Tönung", false, [["other", null], ["number", 50]]]);
  assert.deepEqual(h.sequence().markers.map((m) => m.name), ["Intro"]);
  h.stop();
});

test("without the inner interface, does not offer what needs it", async () => {
  const h = await harness("fake.rules.inner = false;");
  const { features, simulated } = h.adapter.capabilities();
  assert.equal(simulated, false);
  assert.deepEqual([features["effects.video"], features["transitions.video"], features["clip.split"], features["effects.keyframes"]], [false, false, true, true]);
  await assert.rejects(h.adapter.apply({ type: "effect.add", clipId: h.clip("A.mp4").id, matchName: "x" }), /inner interface/);
  h.stop();
});

for (const follows of [false, true]) {
  test(`trims both edges with the frames in place (the in point ${follows ? "follows by itself" : "has to be set"})`, async () => {
    const h = await harness(`fake.rules.inPointFollows = ${follows};`);
    assertVerified(await h.run([{ type: "clip.trim", clipId: h.clip("B.mp4").id, start: 12, end: 18 }]));
    assertVerified(await h.run([{ type: "clip.trim", clipId: h.clip("B.mp4").id, start: 11, end: 19 }]));
    assert.equal(h.layout()[0], "A0-10@2 B11-19@3 C20-30@2");
    h.stop();
  });
}

for (const unit of ["seconds", "ticks"]) {
  test(`cuts a clip by making its second piece again, when Premiere takes marks in ${unit}`, async () => {
    const h = await harness(`fake.rules.marksIn = "${unit}"; app.project.activeSequence.v[0].items[1].list[1].params[1].value = 140; app.project.rootItem.list[1].markIn = 5 * TICKS; app.project.rootItem.list[1].markOut = 9 * TICKS;`);
    assertVerified(await h.run([
      { type: "clip.split", clipId: h.clip("B.mp4").id, at: 16 },
      { type: "clip.split", clipId: h.clip("B.mp4").id, at: 13 },
      { type: "clip.split", clipId: h.clip("B.mp4", "audio").id, at: 13 },
    ]));
    assert.deepEqual(h.layout(), ["A0-10@2 B10-13@2 B13-16@5 B16-20@8 C20-30@2", "", "", "A0-10@2 B10-13@2 B13-20@5", "", ""], "nothing is left on the other tracks");
    assert.equal(h.clip("B.mp4", "video", 2).effects![1]!.params[1]!.value, 140, "the new piece has the same settings");
    assert.equal(h.world.run("app.project.rootItem.list[1].markIn / TICKS + '-' + app.project.rootItem.list[1].markOut / TICKS"), "5-9", "the person's own marks are put back");
    h.stop();
  });
}

test("with the inner interface off, refuses a cut or a change of track that would lose something, and changes nothing", async () => {
  const h = await harness(`
    var t = app.project.activeSequence.v[0];
    t.items[0].list.push(new Component("AE.ADBE Blur", "Blur", []));
    t.items[1].list[0].params[0].keys = [{ n: 3 * TICKS, value: 10, mode: 0 }];
    t.dissolves.push({ name: "Cross Dissolve", matchName: "x", start: at(29 * TICKS), end: at(30 * TICKS) });`);
  const before = h.layout();
  for (const [name, why] of [["A.mp4", /has the effect "Blur".*razor/], ["B.mp4", /"Opacity" is animated/], ["C.mp4", /has a transition/]] as const) {
    const clip = h.clip(name);
    const cut = await h.run([{ type: "clip.split", clipId: clip.id, at: clip.start + 5 }], false, false);
    assert.equal(cut.results[0]!.status, "failed");
    assert.match(cut.results[0]!.error!, why);
    assert.equal((await h.run([{ type: "clip.move", clipId: h.clip(name).id, start: 40, trackIndex: 1 }], false, false)).results[0]!.status, "failed");
  }
  assert.deepEqual(h.layout(), before);
  h.stop();
});

test("a cut that cannot be finished gives the clip its length back", async () => {
  const h = await harness(`for (var i = 0; i < 3; i++) if (i) { var a = app.project.activeSequence.a[i]; a.items.push(new TrackItem(a, app.project.rootItem.list[2], 0, 60 * TICKS, 0)); }`);
  const before = h.layout();
  const report = await h.run([{ type: "clip.split", clipId: h.clip("B.mp4").id, at: 15 }], false, false);
  assert.match(report.results[0]!.error!, /no audio track that is empty/);
  assert.deepEqual(h.layout(), before);
  h.stop();
});

test("moves along a track, to another track, and back", async () => {
  const h = await harness();
  assertVerified(await h.run([{ type: "clip.move", clipId: h.clip("C.mp4").id, start: 35 }, { type: "clip.move", clipId: h.clip("C.mp4").id, start: 32, trackIndex: 1 }]));
  assert.deepEqual(h.layout().slice(0, 2), ["A0-10@2 B10-20@2", "C32-42@2"]);
  assertVerified(await h.run([{ type: "clip.move", clipId: h.clip("C.mp4").id, start: 20, trackIndex: 0 }]));
  assert.deepEqual(h.layout(), ["A0-10@2 B10-20@2 C20-30@2", "", "", "A0-10@2 B10-20@2", "", ""]);
  h.stop();
});

test("removes, disables, renames and mutes", async () => {
  const h = await harness();
  assertVerified(await h.run([
    { type: "clip.remove", clipId: h.clip("A.mp4").id },
    { type: "clip.setDisabled", clipId: h.clip("B.mp4").id, disabled: true },
    { type: "clip.rename", clipId: h.clip("C.mp4").id, name: 'نهاية "1"\u2028\\' },
    { type: "track.setMuted", trackKind: "audio", trackIndex: 0, muted: true },
  ]));
  assert.equal(h.clip('نهاية "1"\u2028\\').start, 20);
  h.stop();
});

test("sets a setting and animates it, and puts it back", async () => {
  const h = await harness();
  const id = h.clip("B.mp4").id;
  const report = await h.run([
    { type: "effect.setParam", clipId: id, effectIndex: 0, paramIndex: 0, value: 80 },
    { type: "effect.setKeyframes", clipId: id, effectIndex: 1, paramIndex: 1, keyframes: [{ time: 11, value: 100, ease: "linear" }, { time: 12, value: 120, ease: "hold" }] },
    { type: "effect.setKeyframes", clipId: id, effectIndex: 1, paramIndex: 0, keyframes: [{ time: 11, value: [0.5, 0.5], ease: "easeInOut" }, { time: 12, value: [0.2, 0.5], ease: "linear" }] },
  ]);
  assertVerified(report);
  assert.deepEqual(h.clip("B.mp4").effects![1]!.params[1]!.keyframes.map((k) => k.interpolation), ["linear", "hold"]);
  assertVerified(await h.run(report.results.map((r) => r.inverse!).reverse()));
  assert.deepEqual(h.clip("B.mp4").effects!.flatMap((e) => e.params.map((p) => [p.value, p.keyframes.length]))[0], [100, 0]);
  h.stop();
});

test("a keyframe someone else set counts as a curve that cannot be put back", async () => {
  const h = await harness(`app.project.activeSequence.v[0].items[1].list[0].params[0].keys = [{ n: 3 * TICKS, value: 10, mode: 5 }];`);
  const report = await h.run([{ type: "effect.setKeyframes", clipId: h.clip("B.mp4").id, effectIndex: 0, paramIndex: 0, keyframes: [] }]);
  assertVerified(report);
  assert.equal(report.results[0]!.inverse, null);
  h.stop();
});

test("places a graphic, a picture, a sound and a video without covering anything", async () => {
  const h = await harness();
  assertVerified(await h.run([
    { type: "graphic.place", graphicId: "g1", trackIndex: 1, start: 5, file: "C:\\v\\title.mov", name: "Title", duration: 3 },
    { type: "asset.place", assetId: "a1", trackIndex: 1, start: 12, file: "C:\\v\\photo.png", name: "Photo", duration: 2, mediaKind: "image" },
    { type: "asset.place", assetId: "a2", trackIndex: 1, start: 3, file: "C:\\v\\bang.wav", name: "Bang", duration: 4, mediaKind: "audio" },
    { type: "asset.place", assetId: "a3", trackIndex: 1, start: 20, file: "C:\\v\\extra.mp4", name: "Extra", duration: 8, mediaKind: "video" },
  ] as Operation[]));
  assert.deepEqual(h.layout(), ["A0-10@2 B10-20@2 C20-30@2", "t5-8@0 p12-14@0 e20-28@0", "", "A0-10@2 B10-20@2 e20-28@0", "b3-7@0", ""]);
  assert.equal(h.world.run(`app.project.rootItem.list[3].name + app.project.rootItem.list[3].list.length`), "Vibe Editor4");
  h.stop();
});

test("says so when Premiere changes a clip it should not have", async () => {
  // a Premiere that puts everything at the very start
  const h = await harness(`var real = Sequence.prototype.overwriteClip; Sequence.prototype.overwriteClip = function (s, t, v, a) { return real.call(this, s, "0", 0, a); };`);
  const report = await h.run([{ type: "graphic.place", graphicId: "g1", trackIndex: 1, start: 5, file: "C:\\v\\title.mov", name: "Title", duration: 3 } as Operation], true);
  assert.equal(report.results[0]!.status, "failed");
  assert.match(report.results[0]!.error!, /changed another clip.*checkpoint/);
  h.stop();
});

test("adds and removes markers", async () => {
  const h = await harness();
  assertVerified(await h.run([{ type: "marker.add", name: "Chapter", start: 4, duration: 2, markerType: "Chapter" }, { type: "marker.remove", name: "Intro", start: 1 }]));
  assert.deepEqual(h.sequence().markers, [{ name: "Chapter", start: 4, duration: 2, type: "Chapter" }]);
  h.stop();
});

for (const opens of [true, false]) {
  test(`a checkpoint keeps the edited sequence open (copying ${opens ? "opens" : "does not open"} the copy), and can be returned to twice`, async () => {
    const h = await harness(`fake.rules.cloneOpens = ${opens};`);
    const before = h.layout();
    const report = await h.run([{ type: "clip.remove", clipId: h.clip("A.mp4").id }], true);
    assertVerified(report);
    assert.equal(h.sequence().name, "Main");
    assert.equal(report.checkpoint!.name, "Main · checkpoint · test");
    assert.equal(h.world.run("fake.tabs"), 0, "the copy is not left open as a tab");
    assert.equal(h.world.run('(function () { var l = app.project.rootItem.list; for (var i = 0; i < l.length; i++) if (l[i].name === "Vibe Editor checkpoints") return l[i].list.length; })()'), 1);
    for (let i = 0; i < 2; i++) {
      await h.restore(report.checkpoint!.id);
      assert.equal(h.sequence().name, "Main (restored)");
      assert.deepEqual(h.layout(), before);
      await h.run([{ type: "clip.remove", clipId: h.clip("B.mp4").id }]);
    }
    h.stop();
  });
}

test("moves the playhead, selects, and notices changes made by hand", async () => {
  const h = await harness();
  await h.adapter.setPlayhead(7.5);
  assert.equal(await h.adapter.getPlayhead(), 7.5);
  await h.adapter.setSelection([h.clip("B.mp4").id]);
  assert.equal(h.world.run("app.project.activeSequence.v[0].items[1].chosen"), true);
  let changes = 0;
  const stop = h.adapter.onChange(() => changes++);
  await sleep(50);
  h.world.run("app.project.activeSequence.v[0].items[2].move(at(TICKS))");
  for (let i = 0; i < 60 && changes === 0; i++) await sleep(50);
  stop();
  assert.equal(changes, 1);
  h.stop();
});

test("nothing open, and unknown requests", async () => {
  const world = premiere("app.project.activeSequence = 0;");
  assert.deepEqual(JSON.parse(String(world.run(`VIBE.call("read", [{"effectLimit":1}])`))), { ok: true, value: { project: "vibe-editor-test.prproj", sequence: null } });
  assert.match(String(world.run(`VIBE.call("remove", [{"kind":"video","track":0,"start":"0","end":"0"}])`)), /No sequence is open/);
  for (const name of ["nothing", "constructor", "toString"]) assert.match(String(world.run(`VIBE.call("${name}", [])`)), /does not know that request/);
});

const inV = 'app.project.activeSequence.v[0]';

test("the razor is used first, so a timeline without an empty track can be cut too", async () => {
  const h = await harness();
  h.world.run(`app.project.activeSequence.a = app.project.activeSequence.a.slice(0, 1)`);
  await sleep(20);
  assertVerified(await h.run([{ type: "clip.split", clipId: h.clip("B.mp4").id, at: 15 }]));
  h.stop();
});

test("the razor cuts what the documented way would damage", async () => {
  const h = await harness(`${inV}.items[0].list.push(new Component("AE.Blur", "Blur", []));`);
  assertVerified(await h.run([{ type: "clip.split", clipId: h.clip("A.mp4").id, at: 4 }]));
  assert.equal(h.layout()[0], "A0-4@2 A4-10@6 B10-20@2 C20-30@2");
  assertVerified(await h.run([{ type: "clip.move", clipId: h.clip("A.mp4").id, start: 0, trackIndex: 1 }]));
  assert.deepEqual(h.layout().slice(0, 2), ["A4-10@6 B10-20@2 C20-30@2", "A0-4@2"]);
  h.stop();
});

for (const unit of [1, 100]) {
  test(`changes speed, whichever way Premiere wants the number (${unit})`, async () => {
    const h = await harness(`fake.rules.speedUnit = ${unit};`);
    if (unit === 1) assertVerified(await h.run([{ type: "clip.setSpeed", clipId: h.clip("C.mp4").id, speed: 2, reversed: true }]));
    else assert.equal((await h.run([{ type: "clip.setSpeed", clipId: h.clip("C.mp4").id, speed: 2, reversed: true }])).results[0]!.status, "done");
    const clip = h.clip("C.mp4");
    assert.deepEqual([clip.start, Math.round(clip.end), clip.speed, clip.reversed], [20, 25, 2, true]);
    h.stop();
  });
}

test("adds and takes off effects and transitions, for picture and sound", async () => {
  const h = await harness();
  assert.deepEqual(h.adapter.capabilities().catalog!.effects.map((e) => e.name), ["Gaussian Blur", "Tint"]);
  const done = async (operation: Operation) => {
    const { results } = await h.run([operation]);
    assert.equal(results[0]!.status, "done", results[0]!.error ?? "");
  };
  await done({ type: "effect.add", clipId: h.clip("A.mp4").id, matchName: "Gaussian Blur" });
  await done({ type: "effect.add", clipId: h.clip("A.mp4").id, matchName: "Tint" });
  await done({ type: "effect.setParam", clipId: h.clip("A.mp4").id, effectIndex: 3, paramIndex: 0, value: 12 });
  await done({ type: "effect.remove", clipId: h.clip("A.mp4").id, effectIndex: 2, matchName: "AE.Gaussian Blur" });
  assert.deepEqual(h.clip("A.mp4").effects!.slice(2).map((e) => [e.name, e.params[0]!.value]), [["Tint", 12]], "the other effect keeps its setting");
  await done({ type: "effect.add", clipId: h.clip("A.mp4", "audio").id, matchName: "DeNoise" });
  await done({ type: "transition.add", clipId: h.clip("C.mp4").id, edge: "end", matchName: "Cross Dissolve", duration: 1 });
  assert.equal(h.clip("C.mp4").transitionOut!.name, "Cross Dissolve");
  await done({ type: "transition.remove", clipId: h.clip("C.mp4").id, edge: "end" });
  assert.equal(h.clip("C.mp4").transitionOut, undefined);
  h.stop();
});

test("a transition between two clips takes in both, and lies on the side of the clip it was asked for", async () => {
  for (const afterCut of [0, 1]) {
    const h = await harness(`fake.rules.afterCut = ${afterCut};`);
    for (const edge of ["start", "end"] as const) {
      assertVerified(await h.run([{ type: "transition.add", clipId: h.clip("B.mp4").id, edge, matchName: "Cross Dissolve", duration: 1 }]));
      assert.deepEqual([h.clip("B.mp4").transitionIn?.duration, h.clip("A.mp4").transitionOut, h.clip("C.mp4").transitionIn], [edge === "start" ? 1 : undefined, undefined, undefined]);
      assertVerified(await h.run([{ type: "transition.remove", clipId: h.clip("B.mp4").id, edge }]));
    }
    assert.doesNotMatch(String(h.world.run("fake.asked.join(';')")), /one clip/);
    assertVerified(await h.run([{ type: "transition.add", clipId: h.clip("C.mp4").id, edge: "end", matchName: "Cross Dissolve", duration: 1 }]));
    assert.match(String(h.world.run("fake.asked.join(';')")), /one clip$/, "nothing follows the last clip");
    h.stop();
  }
});

test("a request Premiere answers but does not carry out is a failure", async () => {
  for (const [name, operation] of [
    ["setSpeed", { type: "clip.setSpeed", speed: 2, reversed: false }],
    ["addVideoEffect", { type: "effect.add", matchName: "Tint" }],
    ["addTransition", { type: "transition.add", edge: "end", matchName: "Cross Dissolve", duration: 1 }],
    ["addTracks", { type: "track.add", trackKind: "video", count: 1 }],
  ] as const) {
    const h = await harness(`fake.rules.ignored = "${name}";`);
    const before = h.layout();
    const report = await h.run([{ ...operation, ...(operation.type === "track.add" ? {} : { clipId: h.clip("C.mp4").id }) } as Operation]);
    assert.equal(report.results[0]!.status, "failed", name);
    assert.deepEqual(h.layout(), before);
    h.stop();
  }
});

test("adds, renames, locks and removes tracks; plays; takes a frame", async () => {
  const h = await harness();
  assertVerified(await h.run([{ type: "track.add", trackKind: "video", count: 2 }, { type: "track.rename", trackKind: "video", trackIndex: 4, name: "Titles" }]));
  assert.deepEqual(h.sequence().videoTracks.slice(3).map((t) => t.name), ["Video 4", "Titles"]);
  assertVerified(await h.run([{ type: "track.remove", trackKind: "video", trackIndex: 3 }]));
  assert.equal(h.sequence().videoTracks.length, 4);
  assert.equal((await h.run([{ type: "track.setLocked", trackKind: "audio", trackIndex: 0, locked: true }])).results[0]!.status, "done");
  assert.equal(h.world.run("app.project.activeSequence.a[0].locked"), true);
  await h.adapter.setPlaying(true);
  await h.adapter.writeFrame(61.04, "C:\\t\\f.png");
  assert.equal(h.world.run("fake.asked.join(';')"), "play;frame,00:01:01:01,C:\\t\\f.png");
  h.stop();
});

test("the project: bins, names, imports, sequences", async () => {
  const h = await harness();
  const ok = async (operation: Operation) => {
    const { results } = await h.run([operation], false, false);
    assert.equal(results[0]!.status, "done", results[0]!.error ?? "");
  };
  await ok({ type: "bin.create", name: "Music" });
  let list = await h.adapter.readProject();
  const id = (name: string) => list.items.find((item) => item.name === name)!.id;
  await ok({ type: "item.move", itemIds: [id("B.mp4")], binId: id("Music") });
  await ok({ type: "item.rename", itemId: id("A.mp4"), name: "Interview" });
  await ok({ type: "media.import", refs: ["file"], files: ["C:\\v\\bang.wav"], binId: id("Music") });
  list = await h.adapter.readProject();
  assert.deepEqual(list.items.filter((item) => item.binId === id("Music")).map((item) => item.name), ["B.mp4", "bang.wav"]);
  assert.ok(id("Interview"));
  await ok({ type: "sequence.resize", width: 1080, height: 1920 });
  assert.deepEqual([h.sequence().width, h.sequence().height], [1080, 1920]);
  await ok({ type: "sequence.create", name: "Empty" });
  assert.deepEqual([h.sequence().name, h.sequence().duration], ["Empty", 0]);
  await ok({ type: "sequence.create", name: "From B", itemIds: [id("B.mp4")] });
  assert.deepEqual([h.sequence().name, h.clip("B.mp4").end], ["From B", 60]);
  list = await h.adapter.readProject();
  await ok({ type: "sequence.open", sequenceId: list.sequences.find((s) => s.name === "Main")!.id });
  await ok({ type: "sequence.rename", name: "Film" });
  await ok({ type: "sequence.duplicate", name: "Film 2" });
  assert.deepEqual([h.sequence().name, h.layout()[0]], ["Film", "A0-10@2 B10-20@2 C20-30@2"], "copying leaves the sequence open and as it was");
  h.stop();
});

test("captions, templates, links, in and out, and export", async () => {
  const h = await harness(`fake.media["C:\\\\t\\\\s.srt"] = { length: 5, video: false, audio: false };`);
  const one = async (operation: Operation) => (await h.run([operation], false, false)).results[0]!;
  const done = async (operation: Operation) => {
    const result = await one(operation);
    assert.equal(result.status, "done", `${operation.type}: ${result.error}`);
  };
  await done({ type: "captions.place", ref: "x", file: "C:\\t\\s.srt", start: 0 });
  await done({ type: "clips.link", clipIds: [h.clip("A.mp4").id, h.clip("A.mp4", "audio").id], linked: true });
  await done({ type: "sequence.setInOut", in: 2, out: 8 });
  await done({ type: "template.place", ref: "x", file: "C:\\t\\l.mogrt", trackIndex: 1, start: 3, texts: [{ setting: "Title", text: "مرحبا" }, { setting: "Name", text: "Sara" }] });
  assert.match((await one({ type: "template.place", ref: "x", file: "C:\\t\\l.mogrt", trackIndex: 2, start: 3, texts: [{ setting: "Nope", text: "a" }] })).error!, /no setting called Nope.*Title, Name/);
  const out = { type: "sequence.export", fileName: "a.mp4", preset: "p", presetFile: "C:\\p.epr", range: "inOut" } as const;
  await done({ ...out, file: "C:\\t\\a.mp4" });
  assert.match((await one({ ...out, file: "C:\\t\\a.mov" })).error!, /writes \.mp4 files/);
  assert.equal(h.world.run("fake.asked.join(';')"), "captions,s.srt,0;link,A.mp4+A.mp4;export,C:\\t\\a.mp4,C:\\p.epr,1");
  h.stop();
});

test("a text is placed at its length, moves by keyframes, and never runs over the clip after it", async () => {
  const h = await harness();
  try {
    const done = async (operation: Operation) => {
      const result = (await h.run([operation], false)).results[0]!;
      assert.equal(result.status, "done", result.error ?? undefined);
    };
    const track = h.sequence().videoTracks.length - 1;
    const text = (start: number, duration: number, more = {}): Operation => ({ type: "text.place", text: "Hi", name: "Hi", file: "C:\\t\\a.mogrt", trackIndex: track, start, duration, ...more });
    const on = () => h.sequence().videoTracks[track]!.clips.filter((clip) => /^Hi|New/.test(clip.name)).map((clip) => [clip.name, clip.start, clip.end]);
    await done(text(202, 2));
    await done(text(200, 2, { enter: "pop", exit: "fade" }));
    assert.deepEqual(on(), [["Hi", 200, 202], ["Hi", 202, 204]]);
    const first = h.clip("Hi");
    const scale = first.effects!.find((effect) => effect.matchName === "AE.ADBE Motion")!.params[1]!;
    assert.ok(scale.keyframes.length > 2);
    assert.ok(scale.keyframes.every((key) => key.time >= 200 - 0.05 && key.time <= 202.05), JSON.stringify(scale.keyframes.map((key) => key.time)));
    await done({ ...text(200, 1.5), name: "New", replaceClipId: first.id } as Operation);
    assert.deepEqual(on(), [["New", 200, 201.5], ["Hi", 202, 204]]);
  } finally {
    h.stop();
  }
});
