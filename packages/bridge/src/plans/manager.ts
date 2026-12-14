// The execution pipeline. Every change to the project goes through this class:
//
//   check → (ask the person, when the rules say so) → checkpoint → execute → verify → record
//
// `execute` is private and is reached from four places:
//   approve   the person confirmed a plan (their own approval)
//   applyNow  Claude applies ordinary edits the person asked for (policy approval: nothing that
//             removes anything, always with a checkpoint; the executor enforces both again)
//   undo      the person pressed Undo, or asked Claude to undo one of Claude's own changes
//   rollback  the person only
// Nothing else in the bridge can send the executor a command that changes the project.
import crypto from "node:crypto";
import { DESTRUCTIVE, ExecutionReportSchema, PROJECT_ONLY, affectedBy, checkPlan, describeOperation, missingDependencies, withImpliedDependencies } from "@vibe/protocol";
import type { Capabilities, ExecutionReport, ExecutorCommand, HistoryOperation, HistoryRecord, Operation, Plan, PlanStep, SequenceSnapshot } from "@vibe/protocol";
import type { ContextStore, SnapshotDiff } from "../context/store.ts";
import type { HistoryStore } from "../history/store.ts";
import type { Logger } from "../logger.ts";
import { displayNameOf, operationIssue } from "../registry/tools.ts";

export interface CommandOutcome {
  ok: boolean;
  error?: string;
  data?: unknown;
  /** set when no answer came: "command_timeout", "executor_gone" or "no_executor" */
  code?: string;
}

/** What to say when a change was sent and no answer came back. */
export const UNKNOWN_OUTCOME = "it may have been applied in part or in full. Look at the timeline. If it changed, Premiere's own Undo (Ctrl+Z) steps back through it, and a copy of the sequence named \"… · checkpoint · …\" was saved in the project before the change if it got that far.";

export interface PlanManagerDeps {
  context: ContextStore;
  history: HistoryStore;
  log: Logger;
  capabilities: () => Capabilities | null;
  /** Sends a command to the executor and resolves with its answer (or a failure on timeout). */
  runCommand: (command: ExecutorCommand, timeoutMs: number) => Promise<CommandOutcome>;
  planTimeoutMs: number;
  /** whether the person allows Premiere's undocumented interface; left out: yes */
  internal?: () => boolean;
  /** called whenever pending plans or history change */
  onChange: () => void;
}

/** Thrown for anything the person should be told; the message is shown as-is. */
export class Refusal extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** An export may take as long as it takes; this only ends the wait for a Premiere that is gone. */
const EXPORT_TIMEOUT_MS = 6 * 3600_000;
const MAX_PENDING = 20;
/** How long to wait for the executor's fresh snapshot after a change. */
const SETTLE_TIMEOUT_MS = 3000;
const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

export class PlanManager {
  private readonly deps: PlanManagerDeps;
  private plans = new Map<string, Plan>();
  private busy = false;

  constructor(deps: PlanManagerDeps) {
    this.deps = deps;
  }

  pending(): Plan[] {
    return [...this.plans.values()];
  }

  private sequence(): SequenceSnapshot {
    const { context } = this.deps;
    if (!context.snapshot) throw new Refusal("no_executor", "Premiere is not connected.");
    if (!context.snapshot.sequence) throw new Refusal("no_sequence", "No sequence is open.");
    return context.snapshot.sequence;
  }

  /** Fills in descriptions, issues and the preview against the current timeline. */
  private evaluate(plan: Pick<Plan, "operations">, sequence: SequenceSnapshot): Pick<Plan, "operations" | "preview"> {
    const capabilities = this.deps.capabilities();
    const steps: PlanStep[] = plan.operations.map((o) => ({ id: o.id, operation: o.operation, dependsOn: o.dependsOn }));
    const check = checkPlan(sequence, steps);
    // Descriptions are written against the state each step will find, so "from … to …" is right mid-plan.
    let state = sequence;
    const operations = plan.operations.map((o) => {
      const description = describeOperation(o.operation, state, displayNameOf(this.deps.capabilities()));
      const issue = operationIssue(o.operation, capabilities, state) ?? check.issues[o.id] ?? null;
      if (!check.issues[o.id]) state = checkPlan(state, [{ id: o.id, operation: o.operation, dependsOn: [] }]).result;
      return { ...o, description, issue, destructive: DESTRUCTIVE.has(o.operation.type) };
    });
    return { operations, preview: check.result };
  }

  /** Entry point for the manual composer now and for AI engines later. Never changes the project. */
  propose(input: { title: string; request: string | null; source: Plan["source"]; operations: Operation[] }): Plan {
    const sequence = this.sequence();
    if (this.plans.size >= MAX_PENDING) throw new Refusal("too_many_plans", "Too many plans are waiting. Approve or reject some first.");
    const steps = withImpliedDependencies(input.operations.map((operation) => ({ id: newId("op"), operation, dependsOn: [] })));
    const plan: Plan = {
      id: newId("plan"),
      revision: 1,
      title: input.title,
      request: input.request,
      source: input.source,
      createdAt: new Date().toISOString(),
      sequenceId: sequence.id,
      baseVersion: this.deps.context.snapshot!.version,
      status: "proposed",
      ...this.evaluate({ operations: steps.map((s) => ({ ...s, description: "", destructive: false, issue: null })) }, sequence),
    };
    this.plans.set(plan.id, plan);
    this.deps.log.info("plan.proposed", { planId: plan.id, source: plan.source, operations: plan.operations.length });
    this.deps.onChange();
    return plan;
  }

  private open(planId: string, revision: number): Plan {
    const plan = this.plans.get(planId);
    if (!plan) throw new Refusal("unknown_plan", "That plan no longer exists.");
    if (plan.status !== "proposed") throw new Refusal("plan_busy", "That plan is already running.");
    if (plan.revision !== revision) throw new Refusal("stale_plan", "The timeline or the plan changed since you looked at it. Review it again.");
    return plan;
  }

  edit(planId: string, revision: number, operationId: string, operation: Operation): void {
    const plan = this.open(planId, revision);
    const index = plan.operations.findIndex((o) => o.id === operationId);
    const existing = plan.operations[index];
    if (!existing) throw new Refusal("unknown_operation", "That step is not in the plan.");
    if (existing.operation.type !== operation.type) throw new Refusal("invalid_edit", "A step's type cannot be changed. Reject the plan and propose a new one.");
    const edited = plan.operations.map((o, i) => (i === index ? { ...o, operation } : { ...o, dependsOn: o.dependsOn }));
    const steps = withImpliedDependencies(edited.map((o) => ({ id: o.id, operation: o.operation, dependsOn: [] })));
    const operations = edited.map((o, i) => ({ ...o, dependsOn: steps[i]!.dependsOn }));
    this.plans.set(plan.id, { ...plan, revision: plan.revision + 1, ...this.evaluate({ operations }, this.sequence()) });
    this.deps.onChange();
  }

  reject(planId: string, revision: number): void {
    const plan = this.open(planId, revision);
    this.plans.delete(plan.id);
    const now = new Date().toISOString();
    const sequence = this.deps.context.snapshot?.sequence ?? null;
    this.deps.history.add({
      id: newId("act"),
      createdAt: now,
      finishedAt: now,
      kind: "plan",
      title: plan.title,
      request: plan.request,
      source: plan.source,
      status: "rejected",
      sequence: sequence ? { id: sequence.id, name: sequence.name } : null,
      operations: plan.operations.map((o) => ({ id: o.id, operation: o.operation, description: o.description, destructive: o.destructive, approved: false, result: "not_run", error: null, verified: null, mismatches: [], affected: affectedBy(o.operation, sequence) })),
      checkpoint: null,
      inverse: null,
      target: null,
      undoneBy: null,
      rolledBackBy: null,
      approvedBy: "person",
      planId: plan.id,
      note: "Rejected. Nothing was changed.",
    });
    this.deps.log.info("plan.rejected", { planId });
    this.deps.onChange();
  }

  /** Why these operations could not run on the timeline as it is now, one line per failing step. Empty when they all can. */
  problems(operations: Operation[]): string[] {
    const sequence = this.sequence();
    const capabilities = this.deps.capabilities();
    const steps = operations.map((operation) => ({ id: newId("op"), operation, dependsOn: [] as string[] }));
    const check = checkPlan(sequence, steps);
    return steps.flatMap((step, index) => {
      const issue = operationIssue(step.operation, capabilities, sequence) ?? check.issues[step.id];
      return issue ? [`step ${index + 1}: ${issue}`] : [];
    });
  }

  /**
   * Claude applies changes directly, without a confirmation step. Refused for anything that
   * removes something (that goes through propose and the person's yes). Everything is checked
   * against the current timeline first, and a checkpoint is always saved.
   */
  async applyNow(input: { title: string; request: string | null; operations: Operation[] }): Promise<HistoryRecord> {
    const sequence = this.sequence();
    if (this.deps.context.dirty) throw new Refusal("stale_plan", "The timeline is changing. Read it again in a moment.");
    if (input.operations.some((operation) => DESTRUCTIVE.has(operation.type))) throw new Refusal("needs_confirmation", "Removing something needs the person's confirmation.");
    const problems = this.problems(input.operations);
    if (problems.length > 0) throw new Refusal("invalid_plan", problems.join("; "));
    const steps = withImpliedDependencies(input.operations.map((operation) => ({ id: newId("op"), operation, dependsOn: [] as string[] })));
    let state = sequence;
    const all = steps.map((step) => {
      const description = describeOperation(step.operation, state, displayNameOf(this.deps.capabilities()));
      state = checkPlan(state, [{ ...step, dependsOn: [] }]).result;
      return { id: step.id, operation: step.operation, description, destructive: false, approved: true };
    });
    const record = await this.execute({ kind: "plan", title: input.title, request: input.request, source: "engine", target: null, sequence, all, checkpoint: input.operations.some((operation) => !PROJECT_ONLY.has(operation.type)), approvedBy: "policy", planId: null });
    this.deps.onChange();
    return record;
  }

  /** Approve all operations, or the selected ones. Runs the approved operations immediately. */
  async approve(planId: string, revision: number, operationIds: string[] | undefined, wantCheckpoint: boolean): Promise<HistoryRecord> {
    const plan = this.open(planId, revision);
    const sequence = this.sequence();
    if (this.deps.context.dirty) throw new Refusal("stale_plan", "The timeline is changing. Try again in a moment.");
    if (plan.sequenceId !== sequence.id) throw new Refusal("stale_plan", "This plan was made for a different sequence.");

    const selected = new Set(operationIds ?? plan.operations.map((o) => o.id));
    if (selected.size === 0) throw new Refusal("nothing_selected", "Select at least one step.");
    for (const id of selected) if (!plan.operations.some((o) => o.id === id)) throw new Refusal("unknown_operation", "One of those steps is not in the plan.");
    const steps: PlanStep[] = plan.operations.map((o) => ({ id: o.id, operation: o.operation, dependsOn: o.dependsOn }));
    const missing = missingDependencies(steps, [...selected]);
    if (missing.length > 0) {
      const names = plan.operations.filter((o) => missing.includes(o.id)).map((o) => `"${o.description}"`);
      throw new Refusal("missing_dependency", `The selected steps need ${names.join(" and ")} to run first. Select ${missing.length === 1 ? "it" : "them"} too.`);
    }
    // Re-check exactly what will run, against the timeline as it is now.
    const chosen = plan.operations.filter((o) => selected.has(o.id));
    const capabilities = this.deps.capabilities();
    const unavailable = chosen.map((o) => operationIssue(o.operation, capabilities, sequence)).find((reason) => reason !== null);
    if (unavailable) throw new Refusal("unavailable", unavailable);
    const check = checkPlan(sequence, chosen.map((o) => ({ id: o.id, operation: o.operation, dependsOn: o.dependsOn })));
    const firstIssue = chosen.find((o) => check.issues[o.id] !== undefined);
    if (firstIssue) throw new Refusal("invalid_plan", `"${firstIssue.description}" cannot run: ${check.issues[firstIssue.id]}`);

    this.plans.set(plan.id, { ...plan, status: "executing" });
    this.deps.onChange();
    try {
      return await this.execute({
        kind: "plan",
        title: plan.title,
        request: plan.request,
        source: plan.source,
        target: null,
        sequence,
        all: plan.operations.map((o) => ({ id: o.id, operation: o.operation, description: o.description, destructive: o.destructive, approved: selected.has(o.id) })),
        // A checkpoint is not optional when anything destructive will run.
        checkpoint: (wantCheckpoint && chosen.some((o) => !PROJECT_ONLY.has(o.operation.type))) || chosen.some((o) => o.destructive),
        approvedBy: "person",
        planId: plan.id,
      });
    } finally {
      this.plans.delete(plan.id);
      this.deps.onChange();
    }
  }

  /**
   * Runs a record's inverse operations. "person": they pressed Undo. "policy": they asked Claude
   * to undo, which is allowed only for a change Claude itself made and only when putting it back
   * removes no clip.
   */
  async undo(recordId: string, by: "person" | "policy" = "person"): Promise<HistoryRecord> {
    const record = this.deps.history.get(recordId);
    if (!record) throw new Refusal("unknown_record", "That activity record no longer exists.");
    if (by === "policy") {
      if (record.source !== "engine" || record.kind !== "plan") throw new Refusal("needs_confirmation", "Only a change Claude made can be undone this way. The person can undo this one themselves.");
      if (record.inverse?.some((operation) => DESTRUCTIVE.has(operation.type))) throw new Refusal("needs_confirmation", "Undoing this would remove a clip, so the person has to do it themselves.");
    }
    if (record.undoneBy || record.rolledBackBy) throw new Refusal("already_reversed", "That change was already reversed.");
    if (!record.inverse || record.inverse.length === 0) throw new Refusal("no_inverse", "That change cannot be undone step by step. Use its checkpoint, or Premiere's own undo.");
    const sequence = this.sequence();
    if (this.deps.context.dirty) throw new Refusal("stale_plan", "The timeline is changing. Try again in a moment.");
    if (record.sequence?.id !== sequence.id) throw new Refusal("stale_plan", "That change was made in a different sequence.");
    const steps = record.inverse.map((operation) => ({ id: newId("op"), operation, dependsOn: [] as string[] }));
    const check = checkPlan(sequence, steps);
    if (Object.keys(check.issues).length > 0) {
      throw new Refusal("stale_plan", "The timeline has changed since then, so this cannot be undone step by step. Use the checkpoint if there is one, or Premiere's own undo.");
    }
    let state = sequence;
    const all = steps.map((step) => {
      const description = describeOperation(step.operation, state, displayNameOf(this.deps.capabilities()));
      state = checkPlan(state, [step]).result;
      return { id: step.id, operation: step.operation, description, destructive: false, approved: true };
    });
    const result = await this.execute({ kind: "undo", title: `Undo: ${record.title}`.slice(0, 200), request: null, source: by === "policy" ? "engine" : "user", target: record.id, sequence, all, checkpoint: by === "policy", approvedBy: by, planId: null });
    if (result.status === "executed") this.deps.history.update(record.id, { undoneBy: result.id });
    this.deps.onChange();
    return result;
  }

  /** The person asked to roll back: return the sequence to the checkpoint taken before that change. */
  async rollback(recordId: string): Promise<HistoryRecord> {
    const record = this.deps.history.get(recordId);
    if (!record) throw new Refusal("unknown_record", "That activity record no longer exists.");
    if (!record.checkpoint) throw new Refusal("no_checkpoint", "No checkpoint was saved for that change.");
    if (record.rolledBackBy) throw new Refusal("already_reversed", "That change was already rolled back.");
    if (this.busy) throw new Refusal("busy", "Another change is still running.");
    this.busy = true;
    const createdAt = new Date().toISOString();
    const baseVersion = this.deps.context.snapshot?.version ?? 0;
    try {
      const outcome = await this.deps.runCommand({ name: "checkpoint.restore", checkpointId: record.checkpoint.id }, this.deps.planTimeoutMs);
      if (outcome.ok) await this.settled(baseVersion);
      const result: HistoryRecord = {
        id: newId("act"),
        createdAt,
        finishedAt: new Date().toISOString(),
        kind: "rollback",
        title: `Roll back: ${record.title}`.slice(0, 200),
        request: null,
        source: "user",
        status: outcome.ok ? "executed" : "failed",
        sequence: record.sequence,
        operations: [],
        checkpoint: record.checkpoint,
        inverse: null,
        target: record.id,
        undoneBy: null,
        rolledBackBy: null,
        approvedBy: "person",
        planId: null,
        note: outcome.ok ? `Restored "${record.checkpoint.name}". Changes made after that checkpoint are gone from the sequence.` : `Roll back failed: ${outcome.error ?? "Premiere did not respond."}`,
      };
      this.deps.history.add(result);
      if (outcome.ok) this.deps.history.update(record.id, { rolledBackBy: result.id });
      this.deps.log.info("plan.rollback", { recordId, ok: outcome.ok });
      return result;
    } finally {
      this.busy = false;
      this.deps.onChange();
    }
  }

  private async execute(job: {
    kind: HistoryRecord["kind"];
    title: string;
    request: string | null;
    source: HistoryRecord["source"];
    target: string | null;
    sequence: SequenceSnapshot;
    all: Array<{ id: string; operation: Operation; description: string; destructive: boolean; approved: boolean }>;
    checkpoint: boolean;
    approvedBy: "person" | "policy";
    planId: string | null;
  }): Promise<HistoryRecord> {
    if (this.busy) throw new Refusal("busy", "Another change is still running.");
    this.busy = true;
    const recordId = newId("act");
    const createdAt = new Date().toISOString();
    const approved = job.all.filter((o) => o.approved);
    const baseVersion = this.deps.context.snapshot!.version;
    /** The record as it stands when Premiere has been asked and has not answered. */
    const unanswered = (note: string): HistoryRecord => ({
      id: recordId,
      createdAt,
      finishedAt: new Date().toISOString(),
      kind: job.kind,
      title: job.title,
      request: job.request,
      source: job.source,
      status: "unknown",
      sequence: { id: job.sequence.id, name: job.sequence.name },
      operations: job.all.map((o) => ({ id: o.id, operation: o.operation, description: o.description, destructive: o.destructive, approved: o.approved, result: o.approved ? "unknown" : "not_run", error: null, verified: null, mismatches: [], affected: affectedBy(o.operation, job.sequence) })),
      checkpoint: null,
      inverse: null,
      target: job.target,
      undoneBy: null,
      rolledBackBy: null,
      approvedBy: job.approvedBy,
      planId: job.planId,
      note,
    });
    try {
      // Written before Premiere is asked, so a bridge that stops mid-change leaves a trace.
      this.deps.history.begin(unanswered(`Vibe Editor stopped while this change was running, so ${UNKNOWN_OUTCOME}`));
      const outcome = await this.deps.runCommand(
        {
          name: "plan.execute",
          planId: recordId,
          baseVersion,
          approval: { approvedAt: createdAt, by: job.approvedBy, operationIds: approved.map((o) => o.id) },
          checkpoint: job.checkpoint,
          checkpointLabel: job.title.slice(0, 120),
          internal: this.deps.internal?.() ?? true,
          operations: approved.map((o) => ({ id: o.id, operation: o.operation })),
        },
        approved.some((o) => o.operation.type === "sequence.export") ? EXPORT_TIMEOUT_MS : this.deps.planTimeoutMs
      );
      const parsed = outcome.ok ? ExecutionReportSchema.safeParse(outcome.data) : null;
      const report: ExecutionReport | null = parsed?.success ? parsed.data : null;
      const failure = report ? null : outcome.ok ? "Premiere sent a report that could not be read." : outcome.error ?? "Premiere did not respond.";
      if (report) await this.settled(baseVersion);
      // An answer of "refused" means nothing was touched. No answer at all (Premiere closed, crashed or
      // hung), or one that cannot be read, means nobody knows: never report that as "nothing changed".
      const silent = !report && (outcome.ok || outcome.code === "command_timeout" || outcome.code === "executor_gone");
      if (silent) {
        const record = unanswered(`${outcome.ok ? "Premiere answered in a way that could not be read" : outcome.code === "command_timeout" ? "Premiere stopped answering while this change was running" : "Premiere disconnected while this change was running"}, so ${UNKNOWN_OUTCOME}`);
        this.deps.history.add(record);
        this.deps.history.end(recordId);
        this.deps.log.warn("plan.outcome_unknown", { recordId, kind: job.kind, why: outcome.code ?? "unreadable_report" });
        return record;
      }

      const operations: HistoryOperation[] = job.all.map((o) => {
        const result = report?.results.find((r) => r.operationId === o.id);
        return {
          id: o.id,
          operation: o.operation,
          description: o.description,
          destructive: o.destructive,
          approved: o.approved,
          result: result ? result.status : "not_run",
          error: result?.error ?? null,
          verified: result?.verified ?? null,
          mismatches: result?.mismatches ?? [],
          affected: affectedBy(o.operation, job.sequence),
        };
      });
      const done = report?.results.filter((r) => r.status === "done") ?? [];
      const status: HistoryRecord["status"] = !report || done.length === 0 ? "failed" : done.length === approved.length ? "executed" : "partial";
      // Undo is offered only when every operation that ran has an inverse.
      const inverse = done.length > 0 && done.every((r) => r.inverse !== null) ? done.map((r) => r.inverse!).reverse() : null;
      const unverified = done.filter((r) => r.verified === false).length;
      const record: HistoryRecord = {
        id: recordId,
        createdAt,
        finishedAt: new Date().toISOString(),
        kind: job.kind,
        title: job.title,
        request: job.request,
        source: job.source,
        status,
        sequence: { id: job.sequence.id, name: job.sequence.name },
        operations,
        checkpoint: report?.checkpoint ?? null,
        inverse,
        target: job.target,
        undoneBy: null,
        rolledBackBy: null,
        approvedBy: job.approvedBy,
        planId: job.planId,
        note: failure ?? (unverified > 0 ? `${unverified} step${unverified === 1 ? "" : "s"} did not end up as expected. See the details.` : status === "partial" ? "Stopped at the first step that failed. Earlier steps were applied and were not reversed." : null),
      };
      this.deps.history.add(record);
      this.deps.history.end(recordId);
      this.deps.log.info("plan.executed", { recordId, kind: job.kind, approvedBy: job.approvedBy, status, done: done.length, approved: approved.length, unverified });
      return record;
    } finally {
      this.busy = false;
    }
  }

  /**
   * After a change the executor sends a fresh snapshot. Wait for it, so that whoever acts next
   * (Claude's next tool call, the person's Undo) sees the timeline as it now is. Gives up quietly
   * after a few seconds; anything built on an old snapshot is refused anyway.
   */
  private async settled(baseVersion: number): Promise<void> {
    const deadline = Date.now() + SETTLE_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const { snapshot, dirty } = this.deps.context;
      if (!snapshot || (snapshot.version > baseVersion && !dirty)) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    this.deps.log.warn("plan.snapshot_late", { baseVersion });
  }

  /** The timeline changed: re-check every waiting plan against it. */
  onSnapshot(diff: SnapshotDiff): void {
    const snapshot = this.deps.context.snapshot;
    if (this.plans.size === 0 || !snapshot) return;
    const material = diff.sequenceChanged || diff.tracksChanged || diff.added.length > 0 || diff.removed.length > 0 || diff.changed.length > 0;
    for (const plan of this.plans.values()) {
      if (plan.status !== "proposed") continue;
      if (!snapshot.sequence || snapshot.sequence.id !== plan.sequenceId) {
        this.plans.delete(plan.id); // its sequence is gone; nothing it says is still true
        continue;
      }
      this.plans.set(plan.id, {
        ...plan,
        baseVersion: snapshot.version,
        // A selection change does not alter what the plan would do, so the person need not re-review.
        ...(material ? { revision: plan.revision + 1, ...this.evaluate(plan, snapshot.sequence) } : {}),
      });
    }
    this.deps.onChange();
  }

  /** What Premiere may be asked to do changed (a switch in Settings): waiting plans are looked at again. */
  refresh(): void {
    this.onSnapshot({ sequenceChanged: true, added: [], removed: [], changed: [], tracksChanged: false, selectionChanged: false });
  }

  /** Premiere disconnected: waiting plans describe a timeline we can no longer see. */
  onExecutorGone(): void {
    if (this.plans.size === 0) return;
    this.plans.clear();
    this.deps.onChange();
  }
}
