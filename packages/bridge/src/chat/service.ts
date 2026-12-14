// The chat: one conversation, two interchangeable engines. It is the whole interface.
//
// This owns what the person sees: their messages, Claude's replies, one line per change Claude
// made (with the means to undo it), and a question whenever a change needs their yes. Tool
// calls are not shown; they go to the log. It also owns the canonical transcript used to hand a
// conversation from one engine to the other, the choice of engine and model, and the API key.
// Engines never see the key store or the socket: they get a message, a prompt and the tools.
import crypto from "node:crypto";
import fs from "node:fs";
import type { Attachment, Capabilities, ChatItem, ChatState, EngineId, EngineStatus, HistoryRecord, Plan, ToolInfo } from "@vibe/protocol";
import type { AttachmentStore } from "../attachments/store.ts";
import type { ContextStore } from "../context/store.ts";
import { QUESTIONS_SECTION, SYSTEM_PROMPT } from "../engines/prompt.ts";
import { buildEngineTools } from "../engines/tools.ts";
import { PreparedEdits, templateStatuses, toolStatuses, workflowStatuses } from "../engines/tools.ts";
import type { EngineToolDeps } from "../engines/tools.ts";
import type { Extras } from "../extras/store.ts";
import type { Texts } from "../texts/store.ts";
import type { Draw, Look } from "../engines/more-tools.ts";
import type { Packs, PackStatus } from "../packs/store.ts";
import { workflowsSection } from "../engines/prompt.ts";
import { Transcript } from "../engines/transcript.ts";
import type { Engine, EngineTool } from "../engines/types.ts";
import type { HistoryStore } from "../history/store.ts";
import type { Transcripts } from "../analysis/corrections.ts";
import type { Speech } from "../analysis/speech.ts";
import type { Exports } from "../analysis/subtitles.ts";
import type { Graphics } from "../graphics/store.ts";
import type { Assets } from "../assets/library.ts";
import type { Media } from "../media/ffmpeg.ts";
import type { Logger } from "../logger.ts";
import { Refusal } from "../plans/manager.ts";
import { Halt, Job, RECIPES, orderFor } from "./press.ts";
import type { Recipe } from "./press.ts";
import type { SpeechQuality } from "../analysis/speech.ts";
import type { PlanManager } from "../plans/manager.ts";
import { ANTHROPIC_KEY } from "../secrets/store.ts";
import type { SecretStore } from "../secrets/store.ts";

export interface ChatServiceDeps {
  engines: Engine[];
  secrets: SecretStore;
  /** an API key supplied through the bridge's environment, if any; used when none is stored */
  environmentKey: string | null;
  /** where the engine and model choice is remembered. Never holds a secret. */
  settingsFile: string;
  context: ContextStore;
  plans: PlanManager;
  history: HistoryStore;
  attachments: AttachmentStore;
  /** null when FFmpeg is not installed */
  media: Media | null;
  speech: Speech | null;
  graphics: Graphics | null;
  assets: Assets | null;
  /** plugins and packs the person can install; left out: none */
  extras?: Extras | null;
  texts?: Texts | null;
  /** corrections to transcripts, and the files written for use elsewhere; left out in some tests */
  transcripts?: Transcripts;
  exports?: Exports;
  /** workflow packs; null when there are none (some tests) */
  packs: Packs | null;
  capabilities(): Capabilities | null;
  /** the same, before anything the person switched off is left out */
  premiere(): Capabilities | null;
  /** questions to Premiere that change nothing */
  look?: Look;
  /** the large speech model can be downloaded in the settings */
  canDownloadSpeech?(): boolean;
  /** draws pages for pictures and PDFs; left out: cannot */
  draw?: Draw;
  log: Logger;
  onChat(state: ChatState): void;
  onDelta(itemId: string, text: string): void;
  onEngine(status: EngineStatus): void;
}

interface Settings {
  active: EngineId;
  models: Partial<Record<EngineId, string>>;
  autonomy: "auto" | "ask";
  /** Premiere's undocumented interface may be used */
  internal: boolean;
  /** Claude may ask questions with ready answers before it edits */
  questions: boolean;
  /** which speech model listens, as chosen last */
  listener: SpeechQuality;
}

type EditItem = Extract<ChatItem, { kind: "edit" }>;
type ConfirmItem = Extract<ChatItem, { kind: "confirm" }>;

const megabytes = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} kB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

const MAX_ITEMS = 500;
const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();

export class ChatService {
  private readonly deps: ChatServiceDeps;
  private items: ChatItem[] = [];
  private transcript = new Transcript();
  private settings: Settings;
  private running: { abort: AbortController; activity: string } | null = null;
  /** things that happened outside a reply (a confirmation answered, an undo), told to Claude with the next message */
  private events: string[] = [];
  /** edits a workflow helper worked out, kept between replies so "go on" still finds them */
  private readonly prepared = new PreparedEdits();
  /** plans whose confirmation is being carried out right now */
  private deciding = new Set<string>();
  private pressed: NonNullable<ChatState["press"]> | null = null;
  /** jobs that asked something first: the questions' item, and how to go on */
  private readonly asked = new Map<string, (answers: number[]) => Recipe>();
  /** one-press jobs that took several changes: Undo goes back to before the first */
  private readonly wholeJobs = new Set<string>();
  private signInTimer: ReturnType<typeof setInterval> | undefined;

  constructor(deps: ChatServiceDeps) {
    this.deps = deps;
    this.settings = this.loadSettings();
    if (deps.speech) deps.speech.quality = this.settings.listener;
  }

  // ---------- settings and key ----------

  private loadSettings(): Settings {
    // Claude Code with the person's own plan comes first. Nothing ever moves from it to the API by itself.
    const fallback: Settings = { active: this.deps.engines.find((engine) => engine.id === "claude-code")?.id ?? "claude-api", models: {}, autonomy: "auto", internal: true, questions: false, listener: "fast" };
    try {
      const raw = JSON.parse(fs.readFileSync(this.deps.settingsFile, "utf8")) as Partial<Settings>;
      let active = this.deps.engines.some((engine) => engine.id === raw.active) ? raw.active! : fallback.active;
      // Earlier versions started in API mode and saved that with any other setting. Without a key it was never really chosen.
      if (active === "claude-api" && this.apiKey() === null) active = fallback.active;
      const models: Settings["models"] = {};
      for (const engine of this.deps.engines) {
        const chosen = raw.models?.[engine.id];
        if (typeof chosen === "string" && engine.models.some((model) => model.id === chosen)) models[engine.id] = chosen;
      }
      return { active, models, autonomy: raw.autonomy === "ask" ? "ask" : "auto", internal: raw.internal !== false, questions: raw.questions === true, listener: raw.listener === "accurate" ? "accurate" : "fast" };
    } catch {
      return fallback;
    }
  }

  private saveSettings(): void {
    try {
      fs.writeFileSync(this.deps.settingsFile, JSON.stringify(this.settings, null, 2));
    } catch (error) {
      this.deps.log.warn("settings.save_failed", { error: error as Error });
    }
  }

  /** The key the Claude API engine should use right now. */
  apiKey(): string | null {
    return this.deps.secrets.get(ANTHROPIC_KEY) ?? this.deps.environmentKey;
  }

  private engine(id: EngineId): Engine {
    const engine = this.deps.engines.find((candidate) => candidate.id === id);
    if (!engine) throw new Refusal("unknown_engine", "That engine does not exist.");
    return engine;
  }

  private model(engine: Engine): string {
    return this.settings.models[engine.id] ?? engine.defaultModel;
  }

  status(): EngineStatus {
    const stored = this.deps.secrets.get(ANTHROPIC_KEY);
    return {
      active: this.settings.active,
      engines: this.deps.engines.map((engine) => ({
        id: engine.id,
        label: engine.label,
        detail: engine.detail,
        ...engine.availability(),
        canSignIn: engine.canSignIn ?? false,
        model: this.model(engine),
        models: engine.models,
      })),
      autonomy: this.settings.autonomy,
      questions: this.settings.questions,
      internal: { allowed: this.settings.internal, offered: (this.deps.premiere()?.internal?.length ?? 0) > 0 },
      workflows: this.workflows().map((pack) => ({
        id: pack.id,
        title: pack.title,
        description: pack.description,
        builtIn: pack.builtIn,
        enabled: pack.enabled,
        available: pack.available,
        reason: pack.reason?.slice(0, 400) ?? null,
        needs: pack.needs.map((need) => ({ title: need.title.slice(0, 120), risk: need.risk })),
      })),
      apiKey: stored ? { source: "stored", hint: stored.slice(-4) } : this.deps.environmentKey ? { source: "environment", hint: null } : { source: "none", hint: null },
    };
  }

  state(): ChatState {
    return { items: this.items, busy: this.running !== null, activity: this.running?.activity ?? null, press: this.pressed };
  }

  private idle(): void {
    if (this.running) throw new Refusal("chat_busy", "Claude is still replying. Stop it first, or wait.");
  }

  setEngine(id: EngineId, model?: string): void {
    this.idle();
    const engine = this.engine(id);
    if (model !== undefined && !engine.models.some((candidate) => candidate.id === model)) throw new Refusal("unknown_model", "That model is not available for this engine.");
    const switched = this.settings.active !== id;
    this.settings.active = id;
    if (model !== undefined) this.settings.models[id] = model;
    this.saveSettings();
    this.deps.log.info("engine.selected", { engine: id, model: this.model(engine) });
    if (switched && this.transcript.length > 0) {
      this.push({ id: newId(), at: now(), kind: "notice", level: "info", text: `Switched to ${engine.label}. It will be given the conversation so far.` });
      this.deps.onChat(this.state());
    }
    this.deps.onEngine(this.status());
  }

  /** Looks again at how each engine is signed in. */
  async refreshEngines(): Promise<void> {
    await Promise.all(this.deps.engines.map((engine) => engine.refresh?.()));
    this.deps.onEngine(this.status());
  }

  /** Opens the engine's own sign-in window, then looks every few seconds whether it has worked. */
  signIn(id: EngineId): string {
    const engine = this.engine(id);
    if (!engine.openSignIn || !engine.canSignIn) throw new Refusal("no_sign_in", "There is nothing to sign in to.");
    engine.openSignIn();
    clearInterval(this.signInTimer);
    let looks = 0;
    this.signInTimer = setInterval(() => {
      if (++looks > 60 || !engine.canSignIn) clearInterval(this.signInTimer);
      void this.refreshEngines();
    }, 5000);
    this.signInTimer.unref();
    return "Claude Code opened its own sign-in window. Finish there with your Claude account.";
  }

  stop(): void {
    clearInterval(this.signInTimer);
    this.cancel();
  }

  /** auto: Claude applies ordinary edits itself. ask: every change waits for the person. Takes effect at once. */
  setAutonomy(mode: "auto" | "ask"): void {
    this.settings.autonomy = mode;
    this.saveSettings();
    this.deps.log.info("autonomy.set", { mode });
    this.deps.onEngine(this.status());
  }

  get internalAllowed(): boolean {
    return this.settings.internal;
  }

  /** Whether the interface inside Premiere that Adobe does not document may be used. Takes effect at once. */
  setInternal(allowed: boolean): void {
    this.settings.internal = allowed;
    this.saveSettings();
    this.deps.log.info("internal.set", { allowed });
    this.deps.onEngine(this.status());
  }

  /** Whether Claude may ask questions with ready answers before it edits. It applies from the next message on. */
  setQuestions(allowed: boolean): void {
    this.settings.questions = allowed;
    this.saveSettings();
    this.deps.log.info("questions.set", { allowed });
    this.deps.onEngine(this.status());
  }

  /** Switches a workflow pack on or off. It applies from the next message on. */
  setWorkflow(id: string, enabled: boolean): void {
    if (!this.deps.packs?.setEnabled(id, enabled)) throw new Refusal("unknown_workflow", "There is no workflow with that name.");
    this.deps.onEngine(this.status());
  }

  /** Start-up: changes that were cut short when the bridge last stopped are shown, so nobody is left guessing. */
  reportInterrupted(records: HistoryRecord[]): void {
    for (const record of records.slice(0, 5)) {
      this.push(this.editItem(record));
      this.push({ id: newId(), at: now(), kind: "notice", level: "error", text: `"${record.title}": ${record.note ?? "its outcome is unknown."}`.slice(0, 2000) });
      this.events.push(`Vibe Editor stopped unexpectedly while the change "${record.title}" was being applied, so its outcome is unknown. The person has been told. Read the timeline before any further edit.`);
    }
  }

  /** Tell the panels again what can be used: call when Premiere connects or disconnects. */
  refreshStatus(): void {
    this.deps.onEngine(this.status());
  }

  /** Every tool and ready-made graphic, with whether it can be used right now, for the Tools view. */
  tools(): ToolInfo[] {
    const deps = this.toolDeps("");
    return [...toolStatuses(deps), ...templateStatuses(deps)];
  }

  /**
   * The tools for a Claude outside this chat (see outside/access.ts). They are the same tools,
   * so the same rules hold: removals, or every change if the person chose so, wait for a yes here.
   */
  outsideTools(): EngineTool[] {
    return buildEngineTools(this.toolDeps("(asked in Claude Code, outside this chat)")).map((tool) => ({
      ...tool,
      run: async (input) => {
        const result = await tool.run(input);
        this.deps.log.info("outside.tool", { tool: tool.registryName, ok: !result.isError, summary: result.summary.slice(0, 300) });
        this.deps.onChat(this.state());
        return result;
      },
    }));
  }

  private workflows(): PackStatus[] {
    return workflowStatuses(this.toolDeps(""));
  }

  /** What the tools need. The callbacks put cards in the chat. */
  private toolDeps(text: string): EngineToolDeps {
    return {
      context: this.deps.context,
      plans: this.deps.plans,
      history: this.deps.history,
      attachments: this.deps.attachments,
      media: this.deps.media,
      speech: this.deps.speech,
      graphics: this.deps.graphics,
      onGraphic: (graphic) => {
        // One card per graphic: asking for the same one again does not repeat it.
        if (this.items.some((item) => item.kind === "graphic" && item.graphicId === graphic.id)) return;
        this.push({ id: newId(), at: now(), kind: "graphic", graphicId: graphic.id, title: graphic.title.slice(0, 200), width: graphic.width, height: graphic.height, durationSeconds: graphic.durationSeconds });
      },
      assets: this.deps.assets,
      extras: this.deps.extras ?? null,
      texts: this.deps.texts ?? null,
      onAssets: (card) => {
        this.push({ id: newId(), at: now(), kind: "assets", title: card.title.slice(0, 200), items: card.items.slice(0, 24) });
      },
      transcripts: this.deps.transcripts,
      exports: this.deps.exports,
      onTranscript: ({ ref, title }) => this.push({ id: newId(), at: now(), kind: "transcript", ref, title: title.slice(0, 260) }),
      onFile: (name) => {
        const about = this.deps.exports?.about(name);
        this.push({ id: newId(), at: now(), kind: "file", name, media: about?.media ?? "other", ...(about ? { size: about.size } : {}) });
        this.deps.onChat(this.state());
      },
      mayAsk: () => this.settings.questions,
      onQuestions: (questions) => {
        this.passQuestions();
        this.push({ id: newId(), at: now(), kind: "questions", questions, status: "waiting", answers: [], fixed: false });
      },
      look: this.deps.look,
      draw: this.deps.draw,
      saidByPerson: () => this.items.flatMap((item) => (item.kind === "user" ? [item.text] : [])).concat(text),
      packs: this.deps.packs,
      prepared: this.prepared,
      capabilities: this.deps.capabilities,
      autonomy: () => this.settings.autonomy,
      request: () => (text || "(attachments only)").slice(0, 2000),
      onEdit: (record) => {
        this.push(this.editItem(record));
        // No answer came back from Premiere: say so in words, where the person will see it.
        if (record.status === "unknown") this.notice("error", record.note ?? "The outcome of that change is unknown. Look at the timeline.");
      },
      onConfirm: (plan) => this.push({ id: newId(), at: now(), kind: "confirm", planId: plan.id, revision: plan.revision, title: plan.title.slice(0, 200), steps: this.confirmSteps(plan), status: "waiting" }),
      onUndo: (targetRecordId) => this.markReversed(targetRecordId),
    };
  }

  setKey(raw: string): void {
    const key = raw.trim();
    if (key.length < 8 || /\s/.test(key)) throw new Refusal("invalid_key", "That does not look like an API key.");
    try {
      this.deps.secrets.set(ANTHROPIC_KEY, key);
    } catch {
      throw new Refusal("key_not_saved", "Windows could not store the key securely, so it was not saved.");
    }
    this.deps.log.info("engine.key_saved", { persistent: this.deps.secrets.persistent });
    this.deps.onEngine(this.status());
  }

  clearKey(): void {
    this.deps.secrets.delete(ANTHROPIC_KEY);
    this.deps.log.info("engine.key_removed");
    this.deps.onEngine(this.status());
  }

  // ---------- conversation ----------

  private push(item: ChatItem): void {
    this.items.push(item);
    if (this.pressed?.status === "working") this.pressed.items = [...this.pressed.items, item.id].slice(-200);
    if (this.items.length > MAX_ITEMS) this.items.splice(0, this.items.length - MAX_ITEMS);
  }

  private notice(level: "info" | "error", text: string): void {
    this.push({ id: newId(), at: now(), kind: "notice", level, text: text.slice(0, 2000) });
  }

  clear(): void {
    this.idle();
    // Changes still waiting for a yes belong to the conversation that is being thrown away.
    for (const plan of this.deps.plans.pending()) {
      if (plan.source !== "engine" || plan.status !== "proposed") continue;
      try {
        this.deps.plans.reject(plan.id, plan.revision);
      } catch {
        /* it went away on its own */
      }
    }
    this.items = [];
    this.pressed = null;
    this.asked.clear();
    this.events = [];
    this.transcript.clear();
    this.deps.attachments.clear();
    for (const engine of this.deps.engines) engine.reset();
    this.deps.onChat(this.state());
  }

  cancel(): void {
    this.running?.abort.abort();
  }

  // ---------- changes shown in the chat ----------

  private editItem(record: HistoryRecord): EditItem {
    const ran = record.operations.filter((o) => o.approved);
    const done = ran.filter((o) => o.result === "done").length;
    const status = record.status === "executed" ? "applied" : record.status === "partial" ? "partial" : record.status === "unknown" ? "unknown" : "failed";
    return {
      id: newId(),
      at: now(),
      kind: "edit",
      recordId: record.id,
      title: record.title.slice(0, 200),
      applied: done,
      total: ran.length,
      status,
      undo: done === 0 ? "none" : record.inverse ? "step" : record.checkpoint ? "checkpoint" : "none",
    };
  }

  private confirmSteps(plan: Plan): ConfirmItem["steps"] {
    return plan.operations.map((o) => ({ description: o.description.slice(0, 2000), destructive: o.destructive }));
  }

  private markReversed(recordId: string): void {
    for (const item of this.items) if (item.kind === "edit" && item.recordId === recordId) Object.assign(item, { status: "undone", undo: "none" });
  }

  /** Waiting plans changed (the timeline moved, Premiere went away): keep the questions in the chat true. */
  syncConfirms(): void {
    const pending = new Map(this.deps.plans.pending().map((plan) => [plan.id, plan]));
    let changed = false;
    for (const item of this.items) {
      if (item.kind !== "confirm" || item.status !== "waiting" || this.deciding.has(item.planId)) continue;
      const plan = pending.get(item.planId);
      if (!plan) {
        item.status = "expired";
      } else if (plan.revision === item.revision) {
        continue;
      } else if (plan.operations.some((o) => o.issue)) {
        // The timeline changed under it and it no longer fits. Asking again is Claude's job, with a fresh read.
        item.status = "expired";
        try {
          this.deps.plans.reject(plan.id, plan.revision);
        } catch {
          /* already gone */
        }
      } else {
        item.revision = plan.revision;
        item.steps = this.confirmSteps(plan);
      }
      if (item.status === "expired") this.events.push(`The change "${item.title}" that was waiting for confirmation no longer fits the timeline and was dropped. Nothing was changed.`);
      changed = true;
    }
    if (changed) this.deps.onChat(this.state());
  }

  /** The person answered a confirmation in the chat. This is their own approval. */
  async confirm(planId: string, revision: number, approve: boolean): Promise<void> {
    const item = this.items.find((candidate): candidate is ConfirmItem => candidate.kind === "confirm" && candidate.planId === planId);
    if (!item || item.status !== "waiting") throw new Refusal("unknown_plan", "That question is no longer open.");
    // The steps were worked out again after the timeline changed. A yes to the old list is not a yes to the new one.
    if (approve && revision !== item.revision) throw new Refusal("stale_revision", "The timeline changed and the steps were updated. Read them again, then answer.");
    this.deciding.add(planId);
    try {
      if (!approve) {
        this.deps.plans.reject(planId, item.revision);
        item.status = "cancelled";
        this.events.push(`The person said no to "${item.title}". Nothing was changed.`);
        return;
      }
      const record = await this.deps.plans.approve(planId, item.revision, undefined, true);
      const clean = record.status === "executed" && !record.note;
      item.status = clean ? "applied" : "problem";
      this.push(this.editItem(record));
      if (!clean) this.notice("error", record.note ?? "The change did not finish as expected.");
      this.events.push(`The person said yes to "${item.title}". Result: ${record.status}${record.note ? ` (${record.note})` : ""}. Change id ${record.id}. The timeline has changed; read it again.`);
    } finally {
      this.deciding.delete(planId);
      this.syncConfirms();
      this.deps.onChat(this.state());
    }
  }

  // ---------- one press in the Tools view ----------

  /** Does a tool's job at once. Returns when it has started; what comes of it arrives through onChat. */
  press(id: string, language: string): Promise<void> {
    this.idle();
    const workflow = id.startsWith("workflow:") ? this.status().workflows.find((one) => one.id === id.slice(9)) : undefined;
    const tool = workflow ? { ...workflow, available: workflow.enabled && workflow.available } : this.tools().find((one) => one.name === id);
    if (!tool) throw new Refusal("unknown_tool", "There is no tool with that name.");
    if (!tool.available) throw new Refusal("tool_unavailable", tool.reason ?? "This tool cannot be used right now.");
    const before = this.pressed;
    this.pressed = { tool: id, title: tool.title.slice(0, 200), status: "working", items: [] };
    const recipe = RECIPES[id];
    if (recipe) return this.runRecipe(recipe);
    try {
      const spoken = new Intl.DisplayNames(["en"], { type: "language" }).of(language) ?? "English";
      return this.send("", [], orderFor({ id, title: tool.title, description: tool.description }, spoken));
    } catch (error) {
      this.pressed = before;
      throw error;
    }
  }

  private async runRecipe(recipe: Recipe): Promise<void> {
    const pressed = this.pressed!;
    const abort = new AbortController();
    const running = { abort, activity: "Working" };
    this.running = running;
    this.passQuestions();
    this.deps.onChat(this.state());
    const job = new Job({
      tools: this.toolDeps(pressed.title),
      plans: this.deps.plans,
      signal: abort.signal,
      activity: (text) => {
        running.activity = text;
        this.deps.onChat(this.state());
      },
      subtitleFile: () => this.deps.attachments.newest(/\.(srt|vtt)$/i),
      setListener: (quality) => {
        this.settings.listener = quality;
        if (this.deps.speech) this.deps.speech.quality = quality;
        this.saveSettings();
      },
      undoLast: async () => {
        const last = this.items.filter((item) => item.kind === "edit" && item.undo !== null).at(-1);
        if (last?.kind !== "edit") return null;
        await this.undo(last.recordId);
        return last.status === "undone" ? last.title : "";
      },
      canDownload: this.deps.canDownloadSpeech?.() ?? false,
    });
    let status: "waiting" | "done" | "problem" = "done";
    let said: string;
    try {
      const outcome = await recipe(job);
      if ("ask" in outcome) {
        const item = { id: newId(), at: now(), kind: "questions" as const, questions: outcome.ask, status: "waiting" as const, answers: [], fixed: true };
        this.push(item);
        this.asked.set(item.id, outcome.next);
        status = "waiting";
        said = "";
      } else said = outcome.said;
    } catch (error) {
      status = "problem";
      if (error instanceof Halt || error instanceof Refusal) said = error.message;
      else {
        this.deps.log.error("press.crashed", { tool: pressed.tool, error: error as Error });
        said = "The tool failed inside Vibe Editor. See the bridge log.";
      }
    }
    // However many changes it took, it was one job: one line, and one Undo that takes all of it back.
    const changes = job.records.filter((record) => record.operations.some((o) => o.result === "done") || record.status !== "executed");
    if (changes.length > 0) {
      const first = this.editItem(changes[0]!);
      const worst = changes.find((record) => record.status !== "executed");
      const line = changes.map((record) => this.editItem(record));
      const whole = changes.length > 1 && changes[0]!.checkpoint !== null;
      if (whole) this.wholeJobs.add(first.recordId);
      this.push({ ...first, title: pressed.title, applied: line.reduce((sum, one) => sum + one.applied, 0), total: line.reduce((sum, one) => sum + one.total, 0), status: worst ? (worst.status === "unknown" ? "unknown" : "partial") : "applied", undo: whole ? "checkpoint" : first.undo });
      this.events.push(`The person pressed the tool "${pressed.title}" themselves. Result: ${said} The timeline has changed; read it again.`);
    }
    if (said !== "") this.notice(status === "problem" ? "error" : "info", said);
    pressed.status = status;
    this.deps.log.info("press.ended", { tool: pressed.tool, status, changes: changes.length, said: said.slice(0, 200) });
    this.running = null;
    this.deps.onChat(this.state());
  }

  /** Questions nobody will answer any more: the person wrote something else, or newer ones were asked. */
  private passQuestions(): void {
    for (const item of this.items) if (item.kind === "questions" && item.status === "waiting") item.status = "passed";
  }

  /** The person answered Claude's questions. Their answers become their next message. */
  answer(itemId: string, answers: Array<{ chosen: number[]; text: string }>): Promise<void> {
    this.idle();
    const item = this.items.find((candidate) => candidate.id === itemId);
    if (item?.kind !== "questions" || item.status !== "waiting") throw new Refusal("unknown_question", "Those questions are no longer open.");
    const said = item.questions.map((question, i) => {
      const given = answers[i] ?? { chosen: [], text: "" };
      const chosen = [...new Set(given.chosen)].flatMap((n) => question.options[n]?.label ?? []);
      return [...(question.several ? chosen : chosen.slice(0, 1)), ...(given.text.trim() ? [given.text.trim()] : [])].join(" + ").slice(0, 2000);
    });
    if (said.every((line) => line === "")) throw new Refusal("no_answer", "Choose an answer or write your own.");
    const ofPress = this.pressed?.items.includes(itemId) ?? false;
    const next = this.asked.get(itemId);
    if (next) {
      if (answers.some((given) => given.chosen.length === 0)) throw new Refusal("no_answer", "Choose an answer for each question.");
      this.asked.delete(itemId);
      Object.assign(item, { status: "answered", answers: said });
      if (ofPress) this.pressed!.status = "working";
      else this.pressed = { tool: "captions.make", title: "Make captions", status: "working", items: [] };
      return this.runRecipe(next(answers.map((given) => given.chosen[0] ?? 0)));
    }
    if (ofPress) this.pressed!.status = "working";
    const sent = this.send(item.questions.map((question, i) => `${question.question}\n${said[i] || "—"}`).join("\n\n"));
    Object.assign(item, { status: "answered", answers: said });
    this.deps.onChat(this.state());
    return sent;
  }

  /** The person pressed Undo (or Restore) on a change in the chat. */
  async undo(recordId: string): Promise<void> {
    const record = this.deps.history.get(recordId);
    if (!record) throw new Refusal("unknown_record", "That change is no longer on record.");
    const result = record.inverse && !this.wholeJobs.has(recordId) ? await this.deps.plans.undo(recordId) : await this.deps.plans.rollback(recordId);
    if (result.status === "executed") {
      this.markReversed(recordId);
      this.events.push(`The person undid "${record.title}" themselves. The timeline has changed; read it again.`);
    } else {
      this.notice("error", result.note ?? "That could not be undone.");
    }
    this.deps.onChat(this.state());
  }

  // ---------- replies ----------

  /** Starts a reply. Returns once it has started; the reply itself arrives through onChat and onDelta. */
  send(rawText: string, attachmentIds: string[] = [], order?: string): Promise<void> {
    this.idle();
    const text = rawText.trim();
    const attachments: Attachment[] = attachmentIds.map((id) => {
      const attachment = this.deps.attachments.get(id);
      if (!attachment) throw new Refusal("unknown_attachment", "One of those attachments is no longer available. Attach it again.");
      return attachment;
    });
    if (text === "" && attachments.length === 0 && order === undefined) throw new Refusal("empty_message", "Write a message or attach a file.");
    const engine = this.engine(this.settings.active);
    const availability = engine.availability();
    if (!availability.available) throw new Refusal("engine_unavailable", availability.reason ?? `${engine.label} is not available.`);
    const model = this.model(engine);

    const abort = new AbortController();
    const running = { abort, activity: "Thinking" };
    this.running = running;
    this.passQuestions();
    // A message of the person's own ends what was pressed before; an answer to its question goes on with it.
    if (order === undefined && this.pressed?.status !== "working") this.pressed = null;
    if (order === undefined) this.push({ id: newId(), at: now(), kind: "user", text, attachments });

    // What the engine is given: the message, the attachments by id, and anything that happened since its last reply.
    const told = this.events.length;
    const parts: string[] = [];
    if (told > 0) parts.push(`<since_your_last_reply>\n${this.events.map((event) => `- ${event}`).join("\n")}\n</since_your_last_reply>`);
    parts.push(order ?? (text === "" ? "(No message; see the attachments.)" : text));
    if (attachments.length > 0) {
      parts.push(`<attachments>\n${attachments.map((a) => `- id ${a.id}: "${a.name.replace(/["\n\r<>]/g, " ")}" (${a.kind}, ${megabytes(a.size)})`).join("\n")}\n</attachments>`);
    }
    const engineText = parts.join("\n\n");

    let current: Extract<ChatItem, { kind: "assistant" }> | null = null;
    let replyText = "";
    const closeCurrent = () => {
      if (!current) return;
      current.streaming = false;
      if (current.text.trim() === "") this.items = this.items.filter((item) => item !== current);
      current = null;
    };
    const onText = (delta: string) => {
      if (abort.signal.aborted || delta === "") return;
      if (!current) {
        current = { id: newId(), at: now(), kind: "assistant", text: "", engine: engine.id, model, streaming: true };
        this.push(current);
        if (replyText !== "") replyText += "\n\n";
        this.deps.onChat(this.state());
      }
      current.text += delta;
      replyText += delta;
      this.deps.onDelta(current.id, delta);
    };

    const tools: EngineTool[] = buildEngineTools({ ...this.toolDeps(order !== undefined ? this.pressed!.title : text), ...(order !== undefined ? { mayAsk: () => true } : {}) }).map((tool) => ({
      ...tool,
      // The person sees only that Claude is busy and with what. The call itself goes to the log.
      run: async (input) => {
        closeCurrent();
        running.activity = tool.activity;
        this.deps.onChat(this.state());
        const result = await tool.run(input);
        this.deps.log.info("chat.tool", { tool: tool.registryName, ok: !result.isError, summary: result.summary.slice(0, 300), images: result.images?.length ?? 0 });
        running.activity = "Thinking";
        this.deps.onChat(this.state());
        return result;
      },
    }));

    this.deps.log.info("chat.turn_started", { engine: engine.id, model, attachments: attachments.length, tools: tools.length });
    this.deps.onChat(this.state());

    const seed = this.transcript.seedFor(engine.id);
    return engine
      .run({ text: engineText, seed, system: SYSTEM_PROMPT + (this.settings.questions ? QUESTIONS_SECTION : "") + workflowsSection(this.workflows()), model, tools, signal: abort.signal, onText })
      .catch((error): { kind: "error"; message: string } => {
        this.deps.log.error("chat.engine_crashed", { error: error as Error });
        return { kind: "error", message: "The engine failed unexpectedly. See the bridge log." };
      })
      .then((end) => {
        closeCurrent();
        if (end.kind === "done" || (end.kind === "stopped" && replyText.trim() !== "")) {
          // Only finished exchanges enter the shared transcript; the engine now knows everything up to here.
          this.transcript.add({ role: "user", text: engineText, engine: engine.id });
          this.transcript.add({ role: "assistant", text: replyText.trim() || "(no text)", engine: engine.id });
          this.transcript.markSeen(engine.id);
          this.events.splice(0, told);
        }
        if (end.kind === "cancelled") this.notice("info", "Stopped. Changes already made stay; each has its own Undo.");
        if (end.kind === "stopped") this.notice("info", end.message);
        if (end.kind === "error") this.notice("error", end.message);
        this.deps.log.info("chat.turn_ended", { engine: engine.id, outcome: end.kind });
        if (this.pressed?.status === "working") {
          const { items } = this.pressed;
          const open = this.items.some((item) => items.includes(item.id) && (item.kind === "confirm" || item.kind === "questions") && item.status === "waiting");
          this.pressed.status = open ? "waiting" : end.kind === "error" ? "problem" : "done";
        }
        this.running = null;
        this.deps.onChat(this.state());
        // availability can change with a turn (e.g. the sign-in turned out to have ended)
        this.deps.onEngine(this.status());
      });
  }
}
