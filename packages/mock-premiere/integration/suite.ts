// The integration test: the same nine questions, asked of the real Premiere or of the simulated
// one. Every result says which of the two it came from, and a simulated pass is never evidence
// about Premiere. See docs/REAL_PREMIERE_CHECKLIST.md for how to run it.
//
// It edits only a project made for it: one whose name starts with "vibe-editor-test". That is
// looked at again right before every change. Whatever it changed is put back at the end.
import type { Bridge } from "@vibe/bridge";
import { runEngineTool } from "@vibe/bridge/engines";
import type { ClaudeCodeEngine } from "@vibe/bridge/engines";
import type { PremiereStep, ProjectSnapshot, SequenceSnapshot } from "@vibe/protocol";

export const TEST_PROJECT = /^vibe-editor-test/i;
export const STEPS = {
  claude: "Claude Code answers through the person's Claude plan",
  tools: "Vibe Editor's tools are offered to Claude Code",
  panel: "The panel is open inside Premiere and connected",
  project: "The open project is found, and it is the test project",
  sequence: "The open sequence is found",
  read: "Tracks and clips can be read",
  title: "A title is made and placed on the timeline",
  move: "A clip is moved",
  undo: "Undo puts everything back",
} as const;
export type StepId = keyof typeof STEPS;

export interface StepResult {
  id: StepId;
  what: string;
  /** not-run: something before it was missing, or it was not asked for */
  result: "passed" | "failed" | "not-run";
  detail: string;
}

export interface Report {
  kind: "REAL PREMIERE" | "SIMULATED PREMIERE" | "NO PREMIERE CONNECTED";
  /** true only when every step passed in a real Premiere */
  isEvidenceAboutPremiere: boolean;
  premiereVersion: string | null;
  features: Record<string, boolean>;
  readiness: PremiereStep[];
  steps: StepResult[];
}

const TITLE = "Vibe test title";

class Missing extends Error {}

/** The sequence without what changes from one reading to the next. */
export function essence(sequence: SequenceSnapshot): string {
  const tracks = (list: SequenceSnapshot["videoTracks"]) => list.map((track) => ({ name: track.name, muted: track.muted, clips: track.clips.map(({ id: _id, selected: _selected, ...clip }) => clip) }));
  const { videoTracks, audioTracks, markers, frameRate, width, height } = sequence;
  return JSON.stringify({ frameRate, width, height, markers, video: tracks(videoTracks), audio: tracks(audioTracks) }, (_key, value: unknown) => (typeof value === "number" ? Math.round(value * 1000) / 1000 : value));
}

export interface SuiteOptions {
  bridge: Bridge;
  /** set to have one real message answered by Claude Code; uses a little of the person's plan */
  claude?: ClaudeCodeEngine;
  /** only look; change nothing */
  checkOnly?: boolean;
  /** how long to wait for a change to show up in a new reading */
  settleMs?: number;
  onStep?: (step: StepResult) => void;
}

export async function runSuite({ bridge, claude, checkOnly = false, settleMs = 10_000, onStep }: SuiteOptions): Promise<Report> {
  const steps: StepResult[] = [];
  const passed = (id: StepId) => steps.some((step) => step.id === id && step.result === "passed");
  const step = async (id: StepId, needs: StepId[], run: () => Promise<string>) => {
    const lacking = needs.filter((need) => !passed(need));
    let result: StepResult;
    if (lacking.length > 0) result = { id, what: STEPS[id], result: "not-run", detail: `Needs first: ${lacking.map((need) => STEPS[need]).join("; ")}` };
    else {
      try {
        result = { id, what: STEPS[id], result: "passed", detail: await run() };
      } catch (error) {
        result = { id, what: STEPS[id], result: error instanceof Missing ? "not-run" : "failed", detail: error instanceof Error ? error.message : String(error) };
      }
    }
    steps.push(result);
    onStep?.(result);
  };

  const readiness = await bridge.premiereReadiness();
  const executor = bridge.state().executor;
  const said = (id: PremiereStep["id"]) => readiness.find((found) => found.id === id)?.detail;
  const snapshot = (): ProjectSnapshot => {
    const now = bridge.context.snapshot;
    if (!now) throw new Error(said("read") ?? "The project has not been read.");
    return now;
  };
  const sequence = (): SequenceSnapshot => {
    const { sequence: open } = snapshot();
    if (!open) throw new Error("No sequence is open.");
    return open;
  };
  /** Never edit anything but the project made for this test. */
  const inTestProject = () => {
    const { name } = snapshot().project;
    if (!TEST_PROJECT.test(name)) throw new Error('The open project is not the test project. Make a new one whose name starts with "vibe-editor-test". Nothing was changed.');
  };
  const call = async (name: string, input: unknown): Promise<Record<string, unknown>> => {
    const tool = bridge.chat.outsideTools().find((candidate) => candidate.name === name);
    if (!tool) throw new Missing(`The tool ${name} is not available here.`);
    for (let i = 0; i < 20; i++) {
      const answer = await runEngineTool(tool, input);
      if (answer.isError) throw new Error(answer.text.slice(0, 500));
      const said = JSON.parse(answer.text) as Record<string, unknown>;
      if (!String(said.status ?? "").startsWith("STILL")) return said;
    }
    throw new Error(`${name} did not finish.`);
  };
  const until = async (what: string, test: () => boolean) => {
    const deadline = Date.now() + settleMs;
    while (!test()) {
      if (Date.now() > deadline) throw new Error(`${what} did not show up in a new reading of the timeline.`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  const edit = async (title: string, operations: unknown[]): Promise<void> => {
    inTestProject();
    let done: Record<string, unknown>;
    try {
      done = await call("timeline_edit", { title, snapshotVersion: snapshot().version, operations });
    } finally {
      // Also when the edit went wrong: part of it may have been done, and has to be put back.
      const record = bridge.history.recent(1)[0];
      if (record?.title === title && record.operations.some((operation) => operation.result === "done") && !changes.includes(record.id)) changes.push(record.id);
    }
    if (done.status !== "APPLIED") throw new Error(`The edit was not fully applied: ${JSON.stringify(done).slice(0, 300)}`);
  };
  const takeOffTitle = async () => {
    await until("The title", () => sequence().videoTracks.some((track) => track.clips.some((clip) => clip.name.startsWith(TITLE))));
    const clip = sequence().videoTracks.flatMap((track) => track.clips).find((candidate) => candidate.name.startsWith(TITLE))!;
    await call("timeline_edit", { title: "Integration test: take the title off", snapshotVersion: snapshot().version, operations: [{ type: "graphic.remove", clipId: clip.id }] });
  };
  /** changes not yet put back */
  const changes: string[] = [];

  await step("claude", [], async () => {
    if (!claude) throw new Missing("Not asked for. Add --claude; it uses a little of your Claude plan.");
    await claude.refresh();
    const { available, reason } = claude.availability();
    if (!available) throw new Error(reason ?? "Claude Code is not available.");
    bridge.chat.setEngine("claude-code", "claude-haiku-5-5");
    await bridge.chat.send("Read the timeline with your tool, then say in one short sentence what is open. Change nothing.");
    const answer = bridge.chat.state().items.at(-1);
    if (answer?.kind !== "assistant" || !claude.session) throw new Error(answer?.kind === "notice" ? answer.text : "Claude Code gave no answer.");
    if (claude.session.credential !== "none") throw new Error(`Claude Code used ${claude.session.credential}, not the plan.`);
    return `Claude Code ${claude.session.version} answered with the person's plan and no API key.`;
  });
  await step("tools", ["claude"], async () => {
    const count = claude!.session!.tools;
    if (count === 0) throw new Error("Claude Code saw no tools.");
    return `${count} tools, all from Vibe Editor.`;
  });

  await step("panel", [], async () => {
    if (!executor) throw new Error(said("panel") ?? "Nothing is connected.");
    return executor.capabilities.simulated ? "The SIMULATED Premiere is connected. No panel and no Premiere were involved." : `Connected from Premiere ${executor.host.version}.`;
  });
  await step("project", ["panel"], async () => {
    if (snapshot().project.name === "") throw new Error("No project is open in Premiere.");
    inTestProject();
    return snapshot().project.name;
  });
  await step("sequence", ["project"], async () => {
    const open = sequence();
    return `"${open.name}", ${open.width}x${open.height} at ${Math.round(open.frameRate * 1000) / 1000} frames per second`;
  });
  await step("read", ["sequence"], async () => {
    const open = sequence();
    const clips = open.videoTracks.reduce((sum, track) => sum + track.clips.length, 0);
    if (clips === 0) throw new Error("There is no clip on a video track. Put at least one on the timeline first.");
    return `${open.videoTracks.length} video and ${open.audioTracks.length} audio tracks, ${clips} video clips`;
  });

  let before = "";
  const ready = () => {
    if (checkOnly) throw new Missing("Only looking (--check). Nothing was changed.");
    inTestProject();
    before ||= essence(sequence());
  };
  try {
    await step("title", ["read"], async () => {
      ready();
      // On the top track, after everything on it, so nothing is covered over or replaced. The gap leaves room for the move below.
      const top = sequence().videoTracks.at(-1)!;
      const start = Math.ceil(Math.max(0, ...top.clips.map((clip) => clip.end))) + 3;
      const made = await call("graphic_create", { title: TITLE, template: "title", settings: { text: "Vibe Editor test" }, startsAtSeconds: start, durationSeconds: 2 });
      await edit("Integration test: place a title", [{ type: "graphic.place", graphicId: String(made.graphicId), trackIndex: top.index, start }]);
      await until("The title", () => sequence().videoTracks[top.index]?.clips.some((clip) => Math.abs(clip.start - start) < 0.05 && Math.abs(clip.end - start - 2) < 0.1) === true);
      return `On video track ${top.index + 1}, from ${start} to ${start + 2} seconds, seen in a new reading of the timeline.`;
    });
    await step("move", ["read"], async () => {
      ready();
      // The last clip on its track, a second later: there is nothing there it could cover.
      const own = (clip: { name: string }) => !clip.name.startsWith(TITLE);
      const track = sequence().videoTracks.find((candidate) => candidate.clips.some(own))!;
      const clip = track.clips.filter(own).reduce((last, candidate) => (candidate.start > last.start ? candidate : last));
      const to = Math.round((clip.start + 1) * 1000) / 1000;
      await edit("Integration test: move a clip", [{ type: "clip.move", clipId: clip.id, start: to }]);
      const frame = 1 / sequence().frameRate;
      await until("The moved clip", () => sequence().videoTracks[track.index]?.clips.some((candidate) => candidate.name === clip.name && Math.abs(candidate.start - to) <= frame + 0.001) === true);
      return `From ${Math.round(clip.start * 100) / 100} to ${Math.round(to * 100) / 100} seconds on video track ${track.index + 1}, seen in a new reading.`;
    });
    await step("undo", [], async () => {
      if (changes.length === 0) throw new Missing("There was nothing to undo.");
      const count = changes.length;
      while (changes.length > 0) {
        inTestProject();
        const id = changes.at(-1)!;
        // A placed title has no step-by-step undo: it is taken off again.
        if (bridge.history.get(id)?.inverse) await call("timeline_undo", { changeId: id });
        else await takeOffTitle();
        changes.pop();
      }
      await until("The state from before the test", () => essence(sequence()) === before).catch((error: Error) => {
        const after = essence(sequence());
        const at = [...after].findIndex((letter, i) => letter !== before[i]);
        throw new Error(`${error.message} First difference: before ${before.slice(Math.max(0, at - 60), at + 80)} | now ${after.slice(Math.max(0, at - 60), at + 80)}`);
      });
      return `${count} change${count === 1 ? "" : "s"} put back (the move with Undo, the title by taking it off); the timeline reads exactly as it did before.`;
    });
  } finally {
    if (changes.length > 0) onStep?.({ id: "undo", what: STEPS.undo, result: "failed", detail: `${changes.length} change(s) could not be put back. Close the test project without saving.` });
  }

  const real = executor !== null && !executor.capabilities.simulated;
  return {
    kind: executor === null ? "NO PREMIERE CONNECTED" : real ? "REAL PREMIERE" : "SIMULATED PREMIERE",
    isEvidenceAboutPremiere: real && steps.every((done) => done.result === "passed"),
    premiereVersion: real ? executor.host.version : null,
    features: executor?.capabilities.features ?? {},
    readiness,
    steps,
  };
}
