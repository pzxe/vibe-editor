// Phase 5 tools are offered only where the connected Premiere can actually do them.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Capabilities } from "@vibe/protocol";
import { catalogIssue, displayNameOf, isEngineCallable, listTools, operationIssue, TOOLS } from "../src/registry/tools.ts";

const all = ["plan.execute", "sequence.read", "clip.split", "clip.rename", "track.mute", "effects.read", "effects.params", "effects.video", "effects.remove", "effects.keyframes", "transitions.video"];
const caps = (features: string[], catalog?: Capabilities["catalog"]): Capabilities => ({ simulated: true, features: Object.fromEntries(features.map((f) => [f, true])), ...(catalog ? { catalog } : {}) });
const catalog = { effects: [{ matchName: "fx.blur", name: "Blur" }], transitions: [{ matchName: "tr.dissolve", name: "Dissolve" }] };
const PHASE_5 = ["clip.split", "clip.rename", "track.setMuted", "effect.add", "effect.remove", "effect.setParam", "effect.setKeyframes", "transition.add", "transition.remove"];

test("the new operations are raw edits: never callable by an engine, only through the pipeline", () => {
  for (const name of PHASE_5) {
    const tool = TOOLS.find((t) => t.name === name);
    assert.ok(tool, `${name} is registered`);
    assert.equal(isEngineCallable(tool), false);
  }
  assert.deepEqual(["clip.effects", "effects.list"].map((name) => TOOLS.find((t) => t.name === name)!.class), ["read", "read"]);
});

test("a Premiere that cannot read effects or run plans is offered none of it", () => {
  const available = (c: Capabilities) => listTools(c).filter((t) => t.available).map((t) => t.name);
  assert.ok([...PHASE_5, "clip.effects", "effects.list"].every((name) => available(caps(all)).includes(name)));
  // what the real-Premiere adapter reports today: it can read the timeline and knows effects exist, nothing more
  const readOnly = available(caps(["sequence.read", "effects.video", "effects.keyframes", "transitions.video"]));
  assert.deepEqual(readOnly.filter((name) => PHASE_5.includes(name) || name === "clip.effects"), []);
  assert.match(operationIssue({ type: "clip.split", clipId: "c", at: 1 }, caps(["plan.execute"]))!, /not available in this version of Premiere/);
  assert.match(operationIssue({ type: "effect.setParam", clipId: "c", effectIndex: 0, paramIndex: 0, value: 1 }, caps(all.filter((f) => f !== "effects.params")))!, /not available/);
});

test("effects and transitions must come from the connected Premiere's own catalog", () => {
  const withCatalog = caps(all, catalog);
  assert.equal(operationIssue({ type: "effect.add", clipId: "c", matchName: "fx.blur" }, withCatalog), null);
  assert.equal(operationIssue({ type: "transition.add", clipId: "c", edge: "end", matchName: "tr.dissolve", duration: 1 }, withCatalog), null);
  assert.match(catalogIssue({ type: "effect.add", clipId: "c", matchName: "tr.dissolve" }, withCatalog)!, /no effect with the match name/, "a transition is not an effect");
  assert.match(catalogIssue({ type: "transition.add", clipId: "c", edge: "end", matchName: "nope", duration: 1 }, withCatalog)!, /no transition/);
  assert.match(catalogIssue({ type: "effect.add", clipId: "c", matchName: "fx.blur" }, caps(all))!, /no effect/, "no catalog reported means nothing can be added");
  assert.equal(catalogIssue({ type: "clip.rename", clipId: "c", name: "x" }, caps(all)), null);
  assert.equal(displayNameOf(withCatalog)("fx.blur"), "Blur");
  assert.equal(displayNameOf(null)("fx.blur"), undefined);
});
