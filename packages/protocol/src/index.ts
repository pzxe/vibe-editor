// Wire protocol shared by the bridge, the UI, the UXP panel and the simulated Premiere.
// Every message is validated with these schemas on both ends.
import { z } from "zod";
import { ChatStateSchema, EngineIdSchema, EngineStatusSchema, MAX_ATTACHMENTS } from "./chat.ts";
import { OperationSchema } from "./operations.ts";
import { HistoryRecordSchema, PlanSchema, ToolInfoSchema } from "./plans.ts";
import { ProjectSnapshotSchema } from "./snapshot.ts";

export * from "./snapshot.ts";
export * from "./time.ts";
export * from "./easing.ts";
export * from "./text.ts";
export * from "./operations.ts";
export * from "./plans.ts";
export * from "./chat.ts";

export const PROTOCOL_VERSION = 1;
export const DEFAULT_PORT = 47600;

export const RoleSchema = z.enum(["ui", "executor"]);
export type Role = z.infer<typeof RoleSchema>;

export const HostInfoSchema = z.object({
  app: z.string().min(1).max(64),
  version: z.string().min(1).max(64),
  uxpVersion: z.string().max(64).optional(),
});
export type HostInfo = z.infer<typeof HostInfoSchema>;

/** What the connected Premiere can do. Tools declare the features they need. */
export const CapabilitiesSchema = z.object({
  /** true when the executor is the simulated Premiere, not the real application */
  simulated: z.boolean(),
  features: z.record(z.string().max(64), z.boolean()),
  /** The effects and transitions installed in this Premiere, read once when it connects. */
  catalog: z
    .object({
      effects: z.array(z.object({ matchName: z.string().min(1).max(256), name: z.string().max(256) })).max(5000),
      transitions: z.array(z.object({ matchName: z.string().min(1).max(256), name: z.string().max(256) })).max(2000),
      audioEffects: z.array(z.object({ matchName: z.string().min(1).max(256), name: z.string().max(256) })).max(5000).optional(),
      audioTransitions: z.array(z.object({ matchName: z.string().min(1).max(256), name: z.string().max(256) })).max(2000).optional(),
    })
    .optional(),
  /** Features that rest on an interface inside Premiere that Adobe does not document. The person can switch them off. */
  internal: z.array(z.string().max(64)).max(50).optional(),
  /** where this Premiere is installed, for finding its export presets */
  appFolder: z.string().max(2048).optional(),
});
export type Capabilities = z.infer<typeof CapabilitiesSchema>;

export const ExecutorInfoSchema = z.object({
  host: HostInfoSchema,
  capabilities: CapabilitiesSchema,
  connectedAt: z.string(),
});
export type ExecutorInfo = z.infer<typeof ExecutorInfoSchema>;

export const BridgeStateSchema = z.object({
  bridge: z.object({ version: z.string(), startedAt: z.string(), protocol: z.number() }),
  executor: ExecutorInfoSchema.nullable(),
  uiClients: z.number().int().nonnegative(),
});
export type BridgeState = z.infer<typeof BridgeStateSchema>;

/**
 * Commands the bridge may send to the executor. This list is closed.
 *
 * playhead.set and selection.set are navigation: they never modify the project and need no plan.
 * plan.execute is the only command that changes the project, and it must carry the approval it
 * runs under. There is deliberately no command for a single unapproved edit.
 * An approval is either the person's own (they pressed a button) or "policy": the standing
 * rule that Claude may apply ordinary, reversible edits the person asked for. The executor
 * itself refuses a policy approval for anything that removes something, or without a checkpoint.
 * checkpoint.restore is sent only when the person asks to roll back.
 */
export const ExecutorCommandSchema = z.discriminatedUnion("name", [
  z.object({ name: z.literal("playhead.set"), seconds: z.number().finite().nonnegative() }),
  z.object({ name: z.literal("selection.set"), clipIds: z.array(z.string().max(256)).max(5000) }),
  z.object({
    name: z.literal("plan.execute"),
    planId: z.string().min(1).max(64),
    /** the snapshot version the plan was validated against; the executor refuses if it has moved on */
    baseVersion: z.number().int().nonnegative(),
    approval: z.object({ approvedAt: z.string(), by: z.enum(["person", "policy"]).default("person"), operationIds: z.array(z.string().max(64)).max(200) }),
    checkpoint: z.boolean(),
    checkpointLabel: z.string().max(200),
    /** whether the person allows the undocumented interface to be used */
    internal: z.boolean().default(true),
    operations: z.array(z.object({ id: z.string().min(1).max(64), operation: OperationSchema })).min(1).max(200),
  }),
  z.object({ name: z.literal("checkpoint.restore"), checkpointId: z.string().min(1).max(64) }),
  // ---- looking only ----
  z.object({ name: z.literal("project.read") }),
  /** Writes one finished frame of the open sequence, effects and all, as a PNG at a path the bridge chose. */
  z.object({ name: z.literal("frame.write"), seconds: z.number().finite().nonnegative(), file: z.string().min(1).max(2048) }),
  z.object({ name: z.literal("playback.set"), playing: z.boolean() }),
]);
export type ExecutorCommand = z.infer<typeof ExecutorCommandSchema>;

// ---- this computer ----
export const ComputerCheckSchema = z.object({
  id: z.enum(["bridge", "premiere", "claude-code", "ffmpeg", "browser", "speech", "gpu"]),
  ok: z.boolean(),
  detail: z.string().max(300),
  /** what to do about it, when there is something */
  hint: z.string().max(300).nullable(),
});
export type ComputerCheck = z.infer<typeof ComputerCheckSchema>;

/**
 * One step between "Premiere is on this computer" and "its timeline can be edited".
 * waiting: not looked at, because an earlier step is missing. unknown: looked at, no clear answer.
 */
export const PremiereStepSchema = z.object({
  id: z.enum(["installed", "version", "running", "added", "panel", "project", "sequence", "read", "edit"]),
  state: z.enum(["ok", "no", "unknown", "waiting"]),
  /** what was found, or the exact reason */
  detail: z.string().max(300).nullable(),
});
export type PremiereStep = z.infer<typeof PremiereStepSchema>;

/** Things that are downloaded only when the person asks for them. */
export const HelperIdSchema = z.enum(["speech", "speech-accurate"]);
export type HelperId = z.infer<typeof HelperIdSchema>;
export const HelperInfoSchema = z.object({
  id: HelperIdSchema,
  state: z.enum(["absent", "downloading", "installed"]),
  /** size of the whole download */
  bytes: z.number().int().nonnegative(),
  done: z.number().int().nonnegative(),
  /** why the last try failed */
  error: z.string().max(300).nullable(),
});
export type HelperInfo = z.infer<typeof HelperInfoSchema>;

// Plugins and packs by other makers, installed into Premiere from the Plugins view.
export const ExtraKindSchema = z.enum(["panel", "effect", "sound", "template", "look", "media", "uxp", "installer", "link"]);
export type ExtraKind = z.infer<typeof ExtraKindSchema>;
export const ExtraGroupSchema = z.enum(["editing", "effects", "sound", "looks", "overlays", "sfx"]);
export type ExtraGroup = z.infer<typeof ExtraGroupSchema>;
export const ExtraInfoSchema = z.object({
  id: z.string().max(41),
  name: z.string().max(60),
  publisher: z.string().max(60),
  licence: z.string().max(40),
  version: z.string().max(20),
  kind: ExtraKindSchema,
  group: ExtraGroupSchema,
  about: z.string().max(120),
  /** size of the download; 0 when there is none */
  bytes: z.number().int().nonnegative(),
  done: z.number().int().nonnegative(),
  /** unavailable: something it needs is not on this computer; error says what */
  state: z.enum(["absent", "waiting", "downloading", "installing", "installed", "unavailable"]),
  error: z.string().max(300).nullable(),
});
export type ExtraInfo = z.infer<typeof ExtraInfoSchema>;
export const ExtraActionSchema = z.enum(["install", "cancel", "remove", "open", "page"]);
export type ExtraAction = z.infer<typeof ExtraActionSchema>;

const envelope = { v: z.literal(PROTOCOL_VERSION), id: z.string().min(1).max(64) };
const empty = z.object({});

// ---- client → bridge ----
export const ClientMessageSchema = z.discriminatedUnion("type", [
  z.object({ ...envelope, type: z.literal("auth"), payload: z.object({ token: z.string().min(16).max(256) }) }),
  z.object({ ...envelope, type: z.literal("ping"), payload: empty }),

  // executor channel
  z.object({ ...envelope, type: z.literal("executor.hello"), payload: z.object({ host: HostInfoSchema, capabilities: CapabilitiesSchema }) }),
  z.object({ ...envelope, type: z.literal("executor.snapshot"), payload: z.object({ snapshot: ProjectSnapshotSchema }) }),
  /** The project changed and a new snapshot is on its way. */
  z.object({ ...envelope, type: z.literal("executor.dirty"), payload: empty }),
  /** The project could not be read. `message` is what Premiere answered. The next snapshot takes it back. */
  z.object({ ...envelope, type: z.literal("executor.trouble"), payload: z.object({ message: z.string().max(500) }) }),
  /** Playhead position. Also sent at least once a second as a heartbeat. */
  z.object({ ...envelope, type: z.literal("executor.playhead"), payload: z.object({ seconds: z.number().finite().nonnegative() }) }),
  z.object({ ...envelope, type: z.literal("executor.result"), payload: z.object({ commandId: z.string().max(64), ok: z.boolean(), error: z.string().max(2000).optional(), data: z.unknown().optional() }) }),

  // UI channel
  z.object({ ...envelope, type: z.literal("ui.navigate"), payload: z.object({ seconds: z.number().finite().nonnegative() }) }),
  z.object({
    ...envelope,
    type: z.literal("ui.select"),
    payload: z.object({ clipIds: z.array(z.string().max(256)).max(5000), snapshotVersion: z.number().int().nonnegative() }),
  }),
  /** Manual plan composer. An AI engine proposes through the same pipeline inside the bridge. */
  z.object({ ...envelope, type: z.literal("ui.plan.propose"), payload: z.object({ title: z.string().min(1).max(200), operations: z.array(OperationSchema).min(1).max(200) }) }),
  z.object({
    ...envelope,
    type: z.literal("ui.plan.edit"),
    payload: z.object({ planId: z.string().max(64), revision: z.number().int().nonnegative(), operationId: z.string().max(64), operation: OperationSchema }),
  }),
  z.object({
    ...envelope,
    type: z.literal("ui.plan.decide"),
    payload: z.object({
      planId: z.string().max(64),
      /** the revision the person was looking at; a decision on an older revision is refused */
      revision: z.number().int().nonnegative(),
      decision: z.enum(["approve", "reject"]),
      /** for approve: the operations to run. Omit to approve all. */
      operationIds: z.array(z.string().max(64)).max(200).optional(),
      checkpoint: z.boolean().default(true),
    }),
  }),
  z.object({ ...envelope, type: z.literal("ui.history.undo"), payload: z.object({ recordId: z.string().max(64) }) }),
  z.object({ ...envelope, type: z.literal("ui.history.rollback"), payload: z.object({ recordId: z.string().max(64) }) }),

  // ---- chat and engines ----
  z.object({
    ...envelope,
    type: z.literal("ui.chat.send"),
    /** attachments are ids returned by POST /api/attachments */
    payload: z.object({ text: z.string().max(20_000), attachments: z.array(z.string().max(64)).max(MAX_ATTACHMENTS).default([]) }),
  }),
  /** the person pressed a tool in the Tools view: do its job now */
  z.object({ ...envelope, type: z.literal("ui.tool.press"), payload: z.object({ tool: z.string().regex(/^[A-Za-z][A-Za-z0-9.:_-]{0,79}$/), language: z.string().regex(/^[A-Za-z-]{2,10}$/) }) }),
  z.object({ ...envelope, type: z.literal("ui.internal.set"), payload: z.object({ allowed: z.boolean() }) }),
  z.object({ ...envelope, type: z.literal("ui.questions.set"), payload: z.object({ allowed: z.boolean() }) }),
  /** the person's answers to questions Claude asked: which ready answers (by position), and their own words */
  z.object({
    ...envelope,
    type: z.literal("ui.chat.answer"),
    payload: z.object({ itemId: z.string().min(1).max(64), answers: z.array(z.object({ chosen: z.array(z.number().int().min(0).max(5)).max(6), text: z.string().max(1000).default("") })).min(1).max(5) }),
  }),
  z.object({ ...envelope, type: z.literal("ui.autonomy.set"), payload: z.object({ mode: z.enum(["auto", "ask"]) }) }),
  /** switch one workflow pack on or off */
  z.object({ ...envelope, type: z.literal("ui.workflow.set"), payload: z.object({ id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/), enabled: z.boolean() }) }),
  /** the person's answer to a confirmation Claude asked for in the chat */
  z.object({ ...envelope, type: z.literal("ui.chat.confirm"), payload: z.object({ planId: z.string().min(1).max(64), revision: z.number().int().positive(), approve: z.boolean() }) }),
  /** undo one change shown in the chat */
  z.object({ ...envelope, type: z.literal("ui.chat.undo"), payload: z.object({ recordId: z.string().min(1).max(64) }) }),
  z.object({ ...envelope, type: z.literal("ui.chat.cancel"), payload: empty }),
  z.object({ ...envelope, type: z.literal("ui.chat.clear"), payload: empty }),
  z.object({ ...envelope, type: z.literal("ui.engine.set"), payload: z.object({ engine: EngineIdSchema, model: z.string().min(1).max(64).optional() }) }),
  /** The key goes to the bridge, which stores it encrypted. It is never sent back and never logged. */
  z.object({ ...envelope, type: z.literal("ui.engine.key.set"), payload: z.object({ key: z.string().min(8).max(512) }) }),
  z.object({ ...envelope, type: z.literal("ui.engine.key.clear"), payload: empty }),

  /** Open the engine's own sign-in window. Vibe Editor never sees what is typed there. */
  z.object({ ...envelope, type: z.literal("ui.engine.signin"), payload: z.object({ engine: EngineIdSchema }) }),
  // ---- this computer ----
  z.object({ ...envelope, type: z.literal("ui.computer.check"), payload: empty }),
  /** start, stop or take away one of the downloads; "install" is the person's yes to the size shown */
  z.object({ ...envelope, type: z.literal("ui.helper"), payload: z.object({ id: HelperIdSchema, action: z.enum(["install", "cancel", "remove"]) }) }),
  z.object({ ...envelope, type: z.literal("ui.extras.check"), payload: empty }),
  z.object({ ...envelope, type: z.literal("ui.extra"), payload: z.object({ id: z.string().min(1).max(41), action: ExtraActionSchema }) }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// ---- bridge → client ----
export const ServerMessageSchema = z.discriminatedUnion("type", [
  z.object({ ...envelope, type: z.literal("auth.ok"), payload: z.object({ role: RoleSchema, clientId: z.string() }) }),
  z.object({ ...envelope, type: z.literal("auth.error"), payload: z.object({ reason: z.string() }) }),
  z.object({ ...envelope, type: z.literal("state"), payload: BridgeStateSchema }),
  z.object({ ...envelope, type: z.literal("pong"), payload: empty }),
  z.object({ ...envelope, type: z.literal("error"), payload: z.object({ code: z.string(), message: z.string() }) }),

  // to UI
  z.object({
    ...envelope,
    type: z.literal("snapshot"),
    payload: z.object({ snapshot: ProjectSnapshotSchema.nullable(), dirty: z.boolean(), receivedAt: z.string().nullable() }),
  }),
  z.object({ ...envelope, type: z.literal("playhead"), payload: z.object({ seconds: z.number().finite().nonnegative() }) }),

  z.object({ ...envelope, type: z.literal("plans"), payload: z.object({ plans: z.array(PlanSchema).max(50) }) }),
  z.object({ ...envelope, type: z.literal("history"), payload: z.object({ records: z.array(HistoryRecordSchema).max(200) }) }),
  z.object({ ...envelope, type: z.literal("tools"), payload: z.object({ tools: z.array(ToolInfoSchema).max(500) }) }),
  /** something the person asked for finished; shown briefly */
  z.object({ ...envelope, type: z.literal("notice"), payload: z.object({ message: z.string().max(2000) }) }),

  z.object({ ...envelope, type: z.literal("chat"), payload: ChatStateSchema }),
  /** text appended to an assistant reply that is still being written */
  z.object({ ...envelope, type: z.literal("chat.delta"), payload: z.object({ itemId: z.string().max(64), text: z.string().max(100_000) }) }),
  z.object({ ...envelope, type: z.literal("engine"), payload: EngineStatusSchema }),
  z.object({ ...envelope, type: z.literal("computer"), payload: z.object({ checks: z.array(ComputerCheckSchema).max(20), premiere: z.array(PremiereStepSchema).max(12).default([]), helpers: z.array(HelperInfoSchema).max(10) }) }),
  z.object({ ...envelope, type: z.literal("extras"), payload: z.object({ items: z.array(ExtraInfoSchema).max(300) }) }),

  // to executor
  z.object({ ...envelope, type: z.literal("executor.command"), payload: z.object({ commandId: z.string().max(64), command: ExecutorCommandSchema }) }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

// ---- HTTP: connecting ----
export const ConnectRequestSchema = z.object({
  /** what the bridge left in a file for the programs of this Windows account */
  key: z.string().min(20).max(200),
  role: RoleSchema,
  name: z.string().min(1).max(64),
  /**
   * Only with role "executor": also issue a token for the interface. The panel inside Premiere
   * hosts both the executor and the chat, so it connects both at once.
   */
  withUi: z.boolean().optional(),
});
export type ConnectRequest = z.infer<typeof ConnectRequestSchema>;

export const ConnectResponseSchema = z.object({ token: z.string(), role: RoleSchema, uiToken: z.string().optional() });
export type ConnectResponse = z.infer<typeof ConnectResponseSchema>;

type Body<T extends { type: string }, K extends T["type"]> = Extract<T, { type: K }> extends { payload: infer P } ? P : never;

let counter = 0;
export function makeId(): string {
  counter = (counter + 1) % 1_000_000;
  return `${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function clientMessage<K extends ClientMessage["type"]>(type: K, payload: Body<ClientMessage, K>): ClientMessage {
  return { v: PROTOCOL_VERSION, id: makeId(), type, payload } as ClientMessage;
}

export function serverMessage<K extends ServerMessage["type"]>(type: K, payload: Body<ServerMessage, K>): ServerMessage {
  return { v: PROTOCOL_VERSION, id: makeId(), type, payload } as ServerMessage;
}

/** Parses raw socket data. Returns null for anything that is not a valid message. */
export function parseClientMessage(raw: string): ClientMessage | null {
  try {
    const result = ClientMessageSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function parseServerMessage(raw: string): ServerMessage | null {
  try {
    const result = ServerMessageSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
