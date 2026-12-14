// Host-independent half of the Premiere executor.
//
// `PremiereAdapter` is the compatibility boundary: everything that differs between Premiere
// versions (or between real Premiere and the simulated one) lives behind it. `ExecutorSession`
// contains the behaviour that must be identical everywhere: announcing capabilities, watching
// for changes, publishing snapshots and the playhead, and answering navigation commands.
//
// This file uses only standard timers, so it runs in UXP, Node and browsers alike.
import { DESTRUCTIVE, PROJECT_ONLY, clientMessage, inverseOf, simulate, verify } from "@vibe/protocol";
import type { Capabilities, Checkpoint, ClientMessage, ExecutionReport, ExecutorCommand, HostInfo, Operation, OperationResult, ProjectListing, ProjectSnapshot, ServerMessage } from "@vibe/protocol";

type PlanCommand = Extract<ExecutorCommand, { name: "plan.execute" }>;

export type SnapshotBody = Omit<ProjectSnapshot, "version" | "takenAt">;

export interface PremiereAdapter {
  host(): HostInfo;
  /** Probed at runtime. Features that are false are never used. */
  capabilities(): Capabilities;
  readSnapshot(): Promise<SnapshotBody>;
  getPlayhead(): Promise<number>;
  setPlayhead(seconds: number): Promise<void>;
  /** Clip ids come from the most recent snapshot this adapter produced. */
  setSelection(clipIds: string[]): Promise<void>;
  /**
   * Calls the listener whenever the project may have changed (edit, selection, sequence switch).
   * False positives are fine; a missed change is not. Returns an unsubscribe function.
   */
  onChange(listener: () => void): () => void;

  // ---- changes to the project. Reached only through an approved plan (see ExecutorSession). ----

  /**
   * Performs one operation as one undoable step. Throws when Premiere refuses it.
   * Clip ids come from the most recent readSnapshot(). Returns the id the affected clip has in
   * the next readSnapshot(), when that differs from the id it was addressed by.
   */
  apply(operation: Operation, options?: ApplyOptions): Promise<{ clipId?: string }>;
  /** Saves a copy of the active sequence that restoreCheckpoint can return to. */
  createCheckpoint(label: string): Promise<Checkpoint>;
  restoreCheckpoint(checkpointId: string): Promise<void>;

  // ---- looking, where this Premiere can ----
  readProject?(): Promise<ProjectListing>;
  writeFrame?(seconds: number, file: string): Promise<void>;
  setPlaying?(playing: boolean): Promise<void>;
}

export interface ApplyOptions {
  /** the person allows Premiere's undocumented interface to be used */
  internal: boolean;
}

export interface ExecutorSessionOptions {
  adapter: PremiereAdapter;
  /** Returns false when the message could not be sent (offline). */
  send: (message: ClientMessage) => boolean;
  /** how often the playhead is read; Premiere has no playhead event */
  playheadPollMs?: number;
  /** a playhead message is sent at least this often, so the bridge can tell the executor is alive */
  heartbeatMs?: number;
  /** changes arriving within this window are folded into one snapshot */
  debounceMs?: number;
  onError?: (where: string, error: unknown) => void;
}

export class ExecutorSession {
  private readonly options: Required<Omit<ExecutorSessionOptions, "onError">> & Pick<ExecutorSessionOptions, "onError">;
  private version = 0;
  private unsubscribe: (() => void) | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private reading = false;
  private changedWhileReading = false;
  private lastPlayhead = -1;
  private lastPlayheadSentAt = 0;
  private polling = false;
  private executing = false;

  constructor(options: ExecutorSessionOptions) {
    this.options = { playheadPollMs: 100, heartbeatMs: 1000, debounceMs: 120, ...options };
  }

  /** Call every time the connection to the bridge is (re)established. */
  onConnected(): void {
    const { adapter, send } = this.options;
    send(clientMessage("executor.hello", { host: adapter.host(), capabilities: adapter.capabilities() }));
    this.lastPlayhead = -1; // force a fresh playhead message
    void this.publishSnapshot();
    if (!this.unsubscribe) this.unsubscribe = adapter.onChange(() => this.onProjectChanged());
    if (!this.pollTimer) this.pollTimer = setInterval(() => void this.pollPlayhead(), this.options.playheadPollMs);
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = null;
  }

  /** Feed every message received from the bridge to this method. */
  async onMessage(message: ServerMessage): Promise<void> {
    if (message.type !== "executor.command") return;
    const { commandId, command } = message.payload;
    try {
      const data = await this.run(command);
      this.options.send(clientMessage("executor.result", { commandId, ok: true, data }));
    } catch (error) {
      this.options.onError?.(`command ${command.name}`, error);
      this.options.send(clientMessage("executor.result", { commandId, ok: false, error: error instanceof Error ? error.message : String(error) }));
    }
  }

  private async run(command: ExecutorCommand): Promise<unknown> {
    switch (command.name) {
      case "playhead.set":
        await this.options.adapter.setPlayhead(command.seconds);
        return void this.pollPlayhead();
      case "selection.set":
        return this.options.adapter.setSelection(command.clipIds);
      case "plan.execute":
        return this.executePlan(command);
      case "checkpoint.restore":
        await this.options.adapter.restoreCheckpoint(command.checkpointId);
        return void this.publishSnapshot();
      case "project.read":
        if (!this.options.adapter.readProject) throw new Error("This Premiere panel cannot read the project.");
        return this.options.adapter.readProject();
      case "frame.write":
        if (!this.options.adapter.writeFrame) throw new Error("This Premiere panel cannot write a frame.");
        return this.options.adapter.writeFrame(command.seconds, command.file);
      case "playback.set":
        if (!this.options.adapter.setPlaying) throw new Error("This Premiere panel cannot play or stop.");
        return this.options.adapter.setPlaying(command.playing);
    }
  }

  /**
   * Runs an approved plan. This is the only path in the executor that changes the project.
   * It refuses, before touching anything, when the approval does not cover every operation or
   * when the timeline has moved on since the plan was validated.
   */
  private async executePlan(command: PlanCommand): Promise<ExecutionReport> {
    const { adapter } = this.options;
    const approved = new Set(command.approval.operationIds);
    const unapproved = command.operations.filter((step) => !approved.has(step.id));
    if (unapproved.length > 0) throw new Error("Refused: the plan contains operations that were not approved.");
    if (command.approval.by === "policy") {
      // Applied by Claude without the person pressing anything. Allowed only for changes that can be put back.
      if (command.operations.some((step) => DESTRUCTIVE.has(step.operation.type))) throw new Error("Refused: removing something needs the person's own confirmation.");
      if (!command.checkpoint && command.operations.some((step) => !PROJECT_ONLY.has(step.operation.type))) throw new Error("Refused: a change applied without asking must save a checkpoint first.");
    }
    if (this.executing) throw new Error("Refused: another plan is still running.");
    if (command.baseVersion !== this.version || this.debounceTimer !== null || this.reading) {
      throw new Error("Refused: the timeline changed after this plan was prepared.");
    }

    this.executing = true;
    try {
      let current = (await adapter.readSnapshot()).sequence;
      if (!current) throw new Error("Refused: no sequence is open.");
      const checkpoint = command.checkpoint ? await adapter.createCheckpoint(command.checkpointLabel) : null;

      // Clip ids can change as clips move, so ids named by the plan are mapped to current ids.
      const currentId = new Map<string, string>();
      const results: OperationResult[] = [];
      let failed = false;
      for (const step of command.operations) {
        if (failed) {
          results.push({ operationId: step.id, status: "skipped", error: null, verified: null, mismatches: [], inverse: null });
          continue;
        }
        const original = step.operation;
        const now = (id: string) => currentId.get(id) ?? id;
        const operation: Operation = "clipId" in original ? { ...original, clipId: now(original.clipId) } : "clipIds" in original ? { ...original, clipIds: original.clipIds.map(now) } : original;
        let wasApplied = false;
        try {
          const expected = simulate(current, operation);
          const inverse = inverseOf(operation, current);
          const applied = await adapter.apply(operation, { internal: command.internal });
          wasApplied = true;
          const actual = (await adapter.readSnapshot()).sequence;
          if (!actual) throw new Error("The sequence closed while the plan was running.");
          const newId = "clipId" in operation ? applied.clipId ?? operation.clipId : undefined;
          const mismatches = verify(operation, expected, actual, newId);
          if ("clipId" in original && newId !== undefined) currentId.set(original.clipId, newId);
          results.push({
            operationId: step.id,
            status: "done",
            error: null,
            verified: mismatches.length === 0,
            mismatches,
            inverse: inverse && "clipId" in inverse && newId !== undefined ? { ...inverse, clipId: newId } : inverse,
          });
          current = actual;
        } catch (error) {
          failed = true; // stop here; nothing is rolled back silently
          this.options.onError?.(`operation ${operation.type}`, error);
          const message = error instanceof Error ? error.message : String(error);
          // Premiere took the step and then could not be read: it happened, it just could not be checked.
          if (wasApplied) results.push({ operationId: step.id, status: "done", error: null, verified: false, mismatches: [`The result could not be read back: ${message}`.slice(0, 500)], inverse: null });
          else results.push({ operationId: step.id, status: "failed", error: message, verified: null, mismatches: [], inverse: null });
        }
      }
      return { checkpoint, results };
    } finally {
      this.executing = false;
      // Each change this plan made announced itself and is waiting to be re-read. One snapshot now
      // covers them all, so the next edit (Claude often makes several in a row) is not refused as stale.
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
      void this.publishSnapshot();
    }
  }

  private onProjectChanged(): void {
    // Tell the bridge immediately that what it holds is out of date, then re-read once things settle.
    this.options.send(clientMessage("executor.dirty", {}));
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      // A plan is running: a reading halfway through it would pass for the finished timeline, and the
      // next edit would be built on it. One reading follows when the plan has ended.
      if (this.executing) return;
      void this.publishSnapshot();
    }, this.options.debounceMs);
  }

  private async publishSnapshot(): Promise<void> {
    if (this.reading) {
      // A read is in flight; its result may already be stale. Read again when it finishes.
      this.changedWhileReading = true;
      return;
    }
    this.reading = true;
    try {
      do {
        this.changedWhileReading = false;
        const body = await this.options.adapter.readSnapshot();
        if (this.changedWhileReading) continue; // changed during the read: discard and re-read
        this.version += 1;
        this.options.send(clientMessage("executor.snapshot", { snapshot: { ...body, version: this.version, takenAt: new Date().toISOString() } }));
      } while (this.changedWhileReading);
    } catch (error) {
      this.options.onError?.("readSnapshot", error);
      // Said out loud: "could not be read" must never look like "nothing is open".
      this.options.send(clientMessage("executor.trouble", { message: (error instanceof Error ? error.message : String(error)).slice(0, 500) }));
    } finally {
      this.reading = false;
    }
  }

  private async pollPlayhead(): Promise<void> {
    if (this.polling) return; // a slow read must not pile up
    this.polling = true;
    try {
      const seconds = await this.options.adapter.getPlayhead();
      const now = Date.now();
      if (seconds !== this.lastPlayhead || now - this.lastPlayheadSentAt >= this.options.heartbeatMs) {
        if (this.options.send(clientMessage("executor.playhead", { seconds }))) {
          this.lastPlayhead = seconds;
          this.lastPlayheadSentAt = now;
        }
      }
    } catch (error) {
      this.options.onError?.("getPlayhead", error);
    } finally {
      this.polling = false;
    }
  }
}
