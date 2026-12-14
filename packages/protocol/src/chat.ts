// Chat and AI engine state, as sent between the bridge and the interface.
// The API key travels one way only (interface → bridge, over the loopback socket) and is never sent back.
import { z } from "zod";

export const EngineIdSchema = z.enum(["claude-api", "claude-code"]);
export type EngineId = z.infer<typeof EngineIdSchema>;

const id = z.string().min(1).max(64);
const at = z.string().max(40);

/** A file the person attached to a message. The file itself stays in the bridge's data folder. */
export const AttachmentSchema = z.object({
  id,
  name: z.string().min(1).max(260),
  mime: z.string().max(127),
  size: z.number().int().nonnegative(),
  kind: z.enum(["image", "video", "audio", "text", "other"]),
});
export type Attachment = z.infer<typeof AttachmentSchema>;

export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_BYTES = 200 * 1024 * 1024;

export const QuestionSchema = z.object({
  question: z.string().min(1).max(300).describe("One short question, in the person's language."),
  options: z
    .array(z.object({ label: z.string().min(1).max(80).describe("A few words."), detail: z.string().max(200).optional().describe("What choosing it means, when the label does not say enough.") }))
    .min(2)
    .max(6)
    .describe("Ready answers, the one you would choose first. Do not add 'other': the person can always write their own."),
  several: z.boolean().optional().describe("true when more than one answer may be chosen."),
});
export type Question = z.infer<typeof QuestionSchema>;

export const ChatItemSchema = z.discriminatedUnion("kind", [
  z.object({ id, at, kind: z.literal("user"), text: z.string().max(20_000), attachments: z.array(AttachmentSchema).max(MAX_ATTACHMENTS).default([]) }),
  z.object({
    id,
    at,
    kind: z.literal("assistant"),
    text: z.string().max(200_000),
    engine: EngineIdSchema,
    model: z.string().max(64),
    /** true while the reply is still being written */
    streaming: z.boolean(),
  }),
  /** changes Claude made to the timeline, in one line, with the means to undo them */
  z.object({
    id,
    at,
    kind: z.literal("edit"),
    recordId: z.string().max(64),
    title: z.string().max(200),
    /** steps that ran, and steps that were meant to */
    applied: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
    /** unknown: it was sent to Premiere and no answer came back; it may be applied in part or in full */
    status: z.enum(["applied", "partial", "failed", "undone", "unknown"]),
    /** how it can be put back. step: exactly this change. checkpoint: the timeline as it was before it (later changes are lost too). */
    undo: z.enum(["step", "checkpoint", "none"]),
  }),
  /** changes Claude wants to make that need the person's yes first (something would be removed, or they asked to confirm everything) */
  z.object({
    id,
    at,
    kind: z.literal("confirm"),
    planId: z.string().max(64),
    /** the plan revision these steps describe; a confirmation of an older revision is refused */
    revision: z.number().int().positive(),
    title: z.string().max(200),
    steps: z.array(z.object({ description: z.string().max(2000), destructive: z.boolean() })).max(200),
    status: z.enum(["waiting", "applied", "problem", "cancelled", "expired"]),
  }),
  /** a graphic Claude made, with a preview the person can play */
  z.object({
    id,
    at,
    kind: z.literal("graphic"),
    graphicId: z.string().max(64),
    title: z.string().max(200),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    durationSeconds: z.number().nonnegative(),
  }),
  /** assets Claude found or added to the library, shown as small tiles with who made each and its licence */
  z.object({
    id,
    at,
    kind: z.literal("assets"),
    /** a few words over the tiles, such as what was searched for */
    title: z.string().max(200),
    items: z
      .array(
        z.object({
          /** a search result (res-…) or a library asset (ast-…); the interface asks the bridge for its preview by this */
          ref: z.string().max(64),
          title: z.string().max(200),
          by: z.string().max(200),
          /** short licence name, such as "CC BY 4.0", or "Unknown" */
          licence: z.string().max(60),
          needsCredit: z.boolean(),
          media: z.enum(["image", "audio", "video"]),
          seconds: z.number().nonnegative().optional(),
          inLibrary: z.boolean(),
        }),
      )
      .max(24),
  }),
  /** what is said in a recording; the interface fetches the lines by `ref`, and the person can correct them */
  z.object({ id, at, kind: z.literal("transcript"), ref: z.string().max(64), title: z.string().max(260) }),
  /** a file Vibe Editor wrote for use elsewhere, in its exports folder */
  z.object({
    id,
    at,
    kind: z.literal("file"),
    name: z.string().max(260),
    size: z.number().int().nonnegative().optional(),
    /** what the chat can show of it */
    media: z.enum(["image", "video", "audio", "text", "other"]).default("other"),
  }),
  /** questions Claude asked, each with ready answers; only when the person switched that on */
  z.object({
    id,
    at,
    kind: z.literal("questions"),
    questions: z.array(QuestionSchema).min(1).max(5),
    /** passed: the person went on without answering */
    status: z.enum(["waiting", "answered", "passed"]),
    /** one line per question, once answered */
    answers: z.array(z.string().max(2000)).max(5).default([]),
    /** asked by a tool that was pressed, not by Claude: only the ready answers count, one for every question */
    fixed: z.boolean().default(false),
  }),
  z.object({ id, at, kind: z.literal("notice"), level: z.enum(["info", "error"]), text: z.string().max(2000) }),
]);
export type ChatItem = z.infer<typeof ChatItemSchema>;

export const EngineInfoSchema = z.object({
  id: EngineIdSchema,
  label: z.string().max(64),
  /** where requests are billed and how they are authenticated, in plain words */
  detail: z.string().max(400),
  available: z.boolean(),
  /** why it cannot be used right now, or null */
  reason: z.string().max(400).nullable(),
  /** it can open its own sign-in window now */
  canSignIn: z.boolean().default(false),
  model: z.string().max(64),
  models: z.array(z.object({ id: z.string().max(64), label: z.string().max(64) })).max(20),
});
export type EngineInfo = z.infer<typeof EngineInfoSchema>;

/** One workflow pack as the settings show it. */
export const WorkflowInfoSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/),
  title: z.string().max(60),
  description: z.string().max(300),
  /** false: added on this computer by the person, not part of Vibe Editor */
  builtIn: z.boolean(),
  enabled: z.boolean(),
  /** everything it relies on can be used right now */
  available: z.boolean(),
  /** why not, when it is not available */
  reason: z.string().max(400).nullable(),
  /** what it relies on, in words, with what kind of thing each is */
  needs: z.array(z.object({ title: z.string().max(120), risk: z.enum(["read", "analyze", "generate", "edit", "remove"]) })).max(40),
});
export type WorkflowInfo = z.infer<typeof WorkflowInfoSchema>;

export const EngineStatusSchema = z.object({
  active: EngineIdSchema,
  engines: z.array(EngineInfoSchema).max(8),
  /** auto: Claude applies ordinary edits itself and asks only before removing things. ask: Claude asks before every change. */
  autonomy: z.enum(["auto", "ask"]),
  /** Claude may ask questions with ready answers before it edits */
  questions: z.boolean().default(false),
  /** Whether Premiere's undocumented interface may be used. `offered`: the connected Premiere panel has something that needs it. */
  internal: z.object({ allowed: z.boolean(), offered: z.boolean() }).default({ allowed: true, offered: false }),
  /** the workflow packs Claude can follow, and which are switched on */
  workflows: z.array(WorkflowInfoSchema).max(64).default([]),
  apiKey: z.object({
    /** none: no key. stored: saved by the bridge, encrypted for this Windows account. environment: from the bridge's environment. */
    source: z.enum(["none", "stored", "environment"]),
    /** last four characters of a stored key, so the person can tell which one it is */
    hint: z.string().max(8).nullable(),
  }),
});
export type EngineStatus = z.infer<typeof EngineStatusSchema>;

export const ChatStateSchema = z.object({
  items: z.array(ChatItemSchema).max(2000),
  busy: z.boolean(),
  /** a few words on what Claude is doing right now, for the working indicator; null when idle */
  activity: z.string().max(120).nullable(),
  /** The tool pressed last in the Tools view, with what came of it. */
  press: z
    .object({
      /** a tool's name, or `workflow:` and a workflow's id */
      tool: z.string().max(80),
      title: z.string().max(200),
      /** waiting: it asked something in the chat, or a change needs a yes there */
      status: z.enum(["working", "waiting", "done", "problem"]),
      /** ids of the chat items that came of it, in order */
      items: z.array(z.string().max(64)).max(200),
    })
    .nullable()
    .default(null),
});
export type ChatState = z.infer<typeof ChatStateSchema>;
