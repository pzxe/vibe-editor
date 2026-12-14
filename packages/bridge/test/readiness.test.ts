// The way from "Premiere is on this computer" to "its timeline can be edited", step by step.
// These are made-up computers. Nothing here says anything about a real Premiere.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExecutorInfo, ProjectSnapshot } from "@vibe/protocol";
import { describeFound } from "../src/setup/check.ts";
import { findPremiere, premiereSteps, readProbe, supported } from "../src/premiere/readiness.ts";
import type { Connected, PremiereFound } from "../src/premiere/readiness.ts";

const here: PremiereFound = { installed: ["26.5.1"], running: "26.5.1", added: true };
const alone: Connected = { executor: null, snapshot: null, trouble: null };
const panel = (features: Record<string, boolean> = { "plan.execute": true, "clip.move": true, "clip.trim": true, "sequence.clone": true }, simulated = false): ExecutorInfo => ({ host: { app: "premierepro", version: "26.5.1" }, capabilities: { simulated, features }, connectedAt: "" });
const open = (project: string, sequence: boolean) => ({ project: { name: project }, sequence: sequence ? {} : null }) as unknown as ProjectSnapshot;
const look = (found: PremiereFound, connected: Connected = alone) => Object.fromEntries(premiereSteps(found, connected).map((step) => [step.id, step]));
const states = (found: PremiereFound, connected?: Connected) => premiereSteps(found, connected ?? alone).map((step) => step.state).join(" ");

test("each missing step is named with what was seen, and later ones are not guessed at", () => {
  assert.equal(states({ installed: [], running: null, added: false }), "no waiting no no no waiting waiting waiting waiting");
  assert.equal(states({ ...here, running: null }), "ok ok no ok no waiting waiting waiting waiting");
  const noTool = look({ ...here, added: false });
  assert.match(noTool.added!.detail!, /has not been added/);
  assert.match(noTool.panel!.detail!, /has not connected/);
  const old = look({ installed: ["25.6"], running: "25.6", added: true });
  assert.equal(old.version!.state, "no");
  assert.match(old.version!.detail!, /26\.3 or later/);
  assert.equal(states({ installed: null, running: null, added: true }), "unknown waiting unknown ok no waiting waiting waiting waiting", "no answer from Windows is not the same as not installed");
});

test("what the connected panel says: project, sequence, reading and editing", () => {
  const executor = panel();
  assert.equal(states(here, { executor, snapshot: open("a", true), trouble: null }), "ok ok ok ok ok ok ok ok ok");
  assert.equal(states(here, { executor, snapshot: open("a", false), trouble: null }), "ok ok ok ok ok ok no waiting waiting");
  assert.equal(states(here, { executor, snapshot: open("", false), trouble: null }), "ok ok ok ok ok no waiting waiting waiting");
  const failed = look(here, { executor, snapshot: null, trouble: "asking for the open project failed: busy" });
  assert.equal(failed.read!.state, "no");
  assert.match(failed.read!.detail!, /busy/);
  assert.equal(failed.project!.state, "unknown", "a failed read is not an empty Premiere");
  const readOnly = look(here, { executor: panel({ "clip.move": true }), snapshot: open("a", true), trouble: null });
  assert.equal(readOnly.read!.state, "ok");
  assert.match(readOnly.edit!.detail!, /plan\.execute, clip\.trim, sequence\.clone/);
});

test("the simulated Premiere never counts as the real one", () => {
  const steps = look(here, { executor: panel(undefined, true), snapshot: open("a", true), trouble: null });
  assert.match(steps.panel!.detail!, /simulated/);
  for (const id of ["project", "sequence", "read", "edit"]) assert.equal(steps[id]!.state, "waiting");
});

test("no reason blames licensing, and none gives away a path", () => {
  const everything = JSON.stringify([look({ installed: [], running: null, added: false }), look({ installed: null, running: null, added: false }), look(here), look(here, { executor: panel({}), snapshot: null, trouble: null })]);
  assert.ok(!/licen[sc]e|crack|pirat|genuine/i.test(everything));
  assert.ok(!/[A-Z]:\\/.test(everything));
});

test("the answer from Windows is read with care", async () => {
  assert.deepEqual(readProbe('{"versions":["25.6.2","26.5.1","26.5.1.1"],"running":"26.5.1.1"}'), { installed: ["26.5.1", "25.6.2"], running: "26.5.1" });
  assert.deepEqual(readProbe('{"versions":[],"running":null}'), { installed: [], running: null });
  for (const odd of ["", "null", "{}", "oops"]) assert.deepEqual(readProbe(odd), { installed: null, running: null });
  assert.deepEqual(["26.3", "26.2.9", "27.0", "25.6"].map(supported), [true, false, true, false]);
  if (process.platform !== "win32") return;
  const found = await findPremiere(); // whatever this computer has, it must be an answer
  assert.ok(Array.isArray(found.installed));
});

test("what the installer shows says what is there and what to do, in both its languages", () => {
  const missing = describeFound({ premiere: { installed: [], running: null, added: false }, claude: null, panelIncluded: false }, "en");
  for (const part of [/code\.claude\.com/, /try without Premiere/, /not been tested in Premiere/]) assert.match(missing, part);
  assert.ok(!/API key/i.test(missing), "no key is asked for");
  const good = describeFound({ premiere: here, claude: { state: "plan", plan: "Max" }, panelIncluded: true }, "en");
  assert.match(good, /Claude plan \(Max\)/);
  assert.match(good, /version 26\.5\.1/);
  assert.match(good, /Window > Extensions > Vibe Editor/);
  assert.match(describeFound({ premiere: { ...here, added: false }, claude: null, panelIncluded: true }, "en"), /add the panel to Premiere/);
  const arabic = describeFound({ premiere: here, claude: { state: "signed-out" }, panelIncluded: false }, "ar");
  assert.match(arabic, /تسجيل الدخول إلى Claude/);
  assert.equal(arabic.split("\r\n\r\n").length, missing.split("\r\n\r\n").length);
});
