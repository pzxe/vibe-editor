// Engine: the Claude API, with the person's own Anthropic API key.
//
// A manual tool loop over the Messages API (streaming). The loop is ours on purpose: every
// tool input is validated here before anything runs, and the only tools on offer are the
// read and propose tools from ./tools.ts.
import Anthropic from "@anthropic-ai/sdk";
import type { EngineId } from "@vibe/protocol";
import type { Logger } from "../logger.ts";
import { runEngineTool, toolInputSchema } from "./tools.ts";
import { withSeed } from "./transcript.ts";
import { MAX_TOOL_ROUNDS, MODELS } from "./types.ts";
import type { Availability, Engine, TurnEnd, TurnInput } from "./types.ts";

type Message = Anthropic.Beta.BetaMessage;
type MessageParam = Anthropic.Beta.BetaMessageParam;
type StreamParams = Parameters<Anthropic["beta"]["messages"]["stream"]>[0];

/** The one call the engine makes. Tests replace it with recorded responses. */
export interface MessageStreamer {
  (params: StreamParams, options: { signal: AbortSignal }): { on(event: "text", listener: (delta: string) => void): unknown; finalMessage(): Promise<Message> };
}

export interface ClaudeApiEngineOptions {
  /** the key to use right now, or null when there is none */
  apiKey(): string | null;
  log: Logger;
  /** for tests */
  streamer?: MessageStreamer;
}

/** Models whose requests may be declined by a safety classifier and re-run on another model by the API itself. */
const SERVER_FALLBACK = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2"]);
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const MAX_TOKENS = 32_000;

export class ClaudeApiEngine implements Engine {
  readonly id: EngineId = "claude-api";
  readonly label = "Claude API";
  readonly detail = "Uses your own Anthropic API key. Requests are billed to your Anthropic account.";
  readonly models = MODELS;
  readonly defaultModel = "claude-opus-5-5";

  private readonly options: ClaudeApiEngineOptions;
  /** full native history, including tool calls and thinking blocks, exactly as the API returned them */
  private messages: MessageParam[] = [];
  private client: { key: string; anthropic: Anthropic } | null = null;

  constructor(options: ClaudeApiEngineOptions) {
    this.options = options;
  }

  availability(): Availability {
    if (this.options.streamer) return { available: true, reason: null };
    return this.options.apiKey() ? { available: true, reason: null } : { available: false, reason: "It needs your Anthropic API key." };
  }

  reset(): void {
    this.messages = [];
  }

  private streamer(): MessageStreamer | null {
    if (this.options.streamer) return this.options.streamer;
    const key = this.options.apiKey();
    if (!key) return null;
    if (this.client?.key !== key) this.client = { key, anthropic: new Anthropic({ apiKey: key }) };
    const anthropic = this.client.anthropic;
    return (params, options) => anthropic.beta.messages.stream(params, options);
  }

  async run(input: TurnInput): Promise<TurnEnd> {
    const stream = this.streamer();
    if (!stream) return { kind: "error", message: "It needs your Anthropic API key." };

    // If the turn fails or is cancelled, the history goes back to here, so it never ends on
    // a half-finished exchange the API would reject next time.
    const restorePoint = this.messages.length;
    this.messages.push({ role: "user", content: withSeed(input.seed, input.text) });

    const tools: Anthropic.Beta.BetaTool[] = input.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: toolInputSchema(tool) as Anthropic.Beta.BetaTool["input_schema"],
      // Inputs stream as they are written; they are validated in runEngineTool before use.
      eager_input_streaming: true,
    }));
    const fallback = SERVER_FALLBACK.has(input.model);

    try {
      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        const call = stream(
          {
            model: input.model,
            max_tokens: MAX_TOKENS,
            system: input.system,
            tools,
            messages: this.messages,
            thinking: { type: "adaptive" },
            output_config: { effort: "medium" },
            // caches the stable prefix (tools, system prompt, earlier turns)
            cache_control: { type: "ephemeral" },
            ...(fallback ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
          },
          { signal: input.signal },
        );
        call.on("text", (delta) => input.onText(delta));
        const message = await call.finalMessage();
        this.options.log.debug("engine.api.response", {
          model: message.model,
          stopReason: message.stop_reason,
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens,
          cacheRead: message.usage.cache_read_input_tokens,
        });
        // The whole content goes back next time, unchanged: tool calls and thinking blocks included.
        this.messages.push({ role: "assistant", content: message.content as NonNullable<MessageParam["content"]> });

        if (message.stop_reason === "refusal") {
          this.messages.length = restorePoint;
          return { kind: "stopped", message: "Claude declined to answer this request." };
        }
        if (message.stop_reason === "pause_turn") continue;

        const calls = message.content.filter((block): block is Anthropic.Beta.BetaToolUseBlock => block.type === "tool_use");
        if (calls.length === 0) {
          return message.stop_reason === "max_tokens" ? { kind: "stopped", message: "The reply was cut off because it got too long." } : { kind: "done" };
        }
        if (round === MAX_TOOL_ROUNDS) break;

        // A reply cut off at the length limit may contain a half-written tool input. Never run those.
        const truncated = message.stop_reason === "max_tokens";
        const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
        for (const block of calls) {
          const tool = input.tools.find((candidate) => candidate.name === block.name);
          const result = truncated
            ? { text: "INVALID INPUT: the request was cut off before it was complete, so the tool did not run. Send it again, shorter.", isError: true }
            : tool
              ? await runEngineTool(tool, block.input)
              : { text: `There is no tool called ${block.name}.`, isError: true };
          const images = "images" in result ? result.images ?? [] : [];
          results.push({
            type: "tool_result",
            tool_use_id: block.id,
            content:
              images.length === 0
                ? result.text
                : [{ type: "text", text: result.text }, ...images.map((image) => ({ type: "image" as const, source: { type: "base64" as const, media_type: image.mime, data: image.base64 } }))],
            is_error: result.isError,
          });
        }
        // all results of one reply go back together, in a single message
        this.messages.push({ role: "user", content: results });
      }
      return { kind: "stopped", message: "Stopped: the reply needed too many steps. Try asking for less at once." };
    } catch (error) {
      this.messages.length = restorePoint;
      if (input.signal.aborted || error instanceof Anthropic.APIUserAbortError) return { kind: "cancelled" };
      this.options.log.warn("engine.api.error", { error: error as Error });
      return { kind: "error", message: explain(error) };
    }
  }
}

/** Turns an SDK error into something a person can act on. Most specific first. */
export function explain(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) return "Anthropic rejected the API key.";
  if (error instanceof Anthropic.PermissionDeniedError) return "This API key is not allowed to use that model.";
  if (error instanceof Anthropic.NotFoundError) return "Anthropic does not recognise that model. Pick another model in Settings.";
  if (error instanceof Anthropic.RateLimitError) return "Anthropic is rate-limiting this API key. Wait a moment and try again.";
  if (error instanceof Anthropic.BadRequestError) return `Anthropic refused the request: ${error.message}`.slice(0, 600);
  if (error instanceof Anthropic.APIConnectionError) return "Could not reach Anthropic. Check the internet connection and try again.";
  if (error instanceof Anthropic.APIError) return (error.status && error.status >= 500 ? "Anthropic is having problems right now. Try again shortly." : `Anthropic returned an error (${error.status ?? "unknown"}).`);
  return "Something went wrong while talking to Claude. See the bridge log.";
}
