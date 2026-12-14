// What an AI engine is, as far as the rest of the bridge is concerned.
//
// An engine turns one message from the person into a reply, calling Vibe tools on the way.
// It is given only engine-callable tools (see ./tools.ts). It changes the timeline only by
// handing operations to the execution pipeline, which decides whether the person is asked first.
import type { EngineId } from "@vibe/protocol";
import type { z } from "zod";

export interface ToolResult {
  /** what the model is told */
  text: string;
  isError: boolean;
  /** one line for the log */
  summary: string;
  /** pictures the model is shown along with the text (frames of footage, an attached image) */
  images?: Array<{ mime: "image/jpeg" | "image/png" | "image/gif" | "image/webp"; base64: string }>;
}

export interface EngineTool {
  /** name as the model sees it: letters, digits and underscores only */
  name: string;
  /** the registry tool this is, e.g. "timeline.edit" */
  registryName: string;
  title: string;
  /** a few words for the working indicator while it runs, e.g. "Reading the timeline" */
  activity: string;
  description: string;
  /** input fields; every engine validates against this before the tool runs */
  shape: z.ZodRawShape;
  readOnly: boolean;
  run(input: unknown): Promise<ToolResult>;
}

export interface TurnInput {
  /** what the person just wrote */
  text: string;
  /**
   * Earlier conversation this engine has not seen itself (it happened on another engine),
   * as plain text, or null. See ./transcript.ts.
   */
  seed: string | null;
  system: string;
  model: string;
  tools: EngineTool[];
  signal: AbortSignal;
  /** called with each piece of reply text as it arrives */
  onText(text: string): void;
}

export type TurnEnd =
  /** the reply is complete */
  | { kind: "done" }
  | { kind: "cancelled" }
  /** the reply stopped early; `message` says why, in words for the person */
  | { kind: "stopped"; message: string }
  | { kind: "error"; message: string };

export interface ModelChoice {
  id: string;
  label: string;
}

export interface Availability {
  available: boolean;
  reason: string | null;
}

export interface Engine {
  readonly id: EngineId;
  readonly label: string;
  /** where requests are billed and how they are authenticated, in plain words */
  readonly detail: string;
  /** true when the person could sign in now, in the engine's own window (openSignIn) */
  readonly canSignIn?: boolean;
  readonly models: ModelChoice[];
  readonly defaultModel: string;
  availability(): Availability;
  /** Looks again at what availability() depends on. */
  refresh?(): Promise<void>;
  openSignIn?(): void;
  /** Runs one turn. Never throws: problems come back as the result. */
  run(input: TurnInput): Promise<TurnEnd>;
  /** Forgets the conversation so far. */
  reset(): void;
}

export const MODELS: ModelChoice[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
];

/** Tool calls one reply may make before the bridge stops it. */
export const MAX_TOOL_ROUNDS = 60;
