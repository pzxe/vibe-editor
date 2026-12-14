// Stand-ins for Claude, for tests: recorded model responses played back in order.
// Nothing here talks to the network.
import type { MessageStreamer } from "./claude-api.ts";

type StreamParams = Parameters<MessageStreamer>[0];
type Message = Awaited<ReturnType<ReturnType<MessageStreamer>["finalMessage"]>>;

export type ScriptedBlock = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown } | { type: "thinking"; thinking: string; signature: string };

export interface ScriptedResponse {
  content: ScriptedBlock[];
  stop_reason?: "end_turn" | "tool_use" | "max_tokens" | "refusal" | "pause_turn";
  /** wait this long before answering, so a test can cancel mid-reply */
  delayMs?: number;
  /** fail instead of answering */
  error?: Error;
}

export interface Script {
  streamer: MessageStreamer;
  /** every request the engine made, as sent (messages are copied at call time) */
  requests: StreamParams[];
}

/** Each step is a recorded response, or a function that builds one from the request it receives. */
export function scripted(steps: Array<ScriptedResponse | ((params: StreamParams) => ScriptedResponse)>): Script {
  const requests: StreamParams[] = [];
  let index = 0;
  const streamer: MessageStreamer = (params, options) => {
    requests.push(structuredClone(params));
    const step = steps[index++];
    if (!step) throw new Error(`The script has ${steps.length} responses but the engine asked for another.`);
    const response = typeof step === "function" ? step(params) : step;
    const listeners: Array<(delta: string) => void> = [];
    return {
      on: (_event, listener) => void listeners.push(listener),
      finalMessage: () =>
        new Promise<Message>((resolve, reject) => {
          const fail = () => reject(Object.assign(new Error("Request was aborted."), { name: "AbortError" }));
          if (options.signal.aborted) return fail();
          const timer = setTimeout(() => {
            options.signal.removeEventListener("abort", onAbort);
            if (response.error) return reject(response.error);
            for (const block of response.content) {
              // text arrives in pieces, as it does from the API
              if (block.type === "text") for (const piece of block.text.match(/.{1,12}/gs) ?? []) for (const listener of listeners) listener(piece);
            }
            resolve({
              id: `msg_test_${index}`,
              type: "message",
              role: "assistant",
              model: params.model,
              content: response.content,
              stop_reason: response.stop_reason ?? (response.content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn"),
              stop_sequence: null,
              usage: { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
            } as unknown as Message);
          }, response.delayMs ?? 0);
          const onAbort = () => {
            clearTimeout(timer);
            fail();
          };
          options.signal.addEventListener("abort", onAbort, { once: true });
        }),
    };
  };
  return { streamer, requests };
}

/** The last tool result the engine sent back, parsed if it is JSON. */
export function lastToolResults(params: StreamParams): Array<{ content: string; is_error: boolean; json: Record<string, unknown> | null; images: number }> {
  const last = params.messages[params.messages.length - 1];
  if (!last || typeof last.content === "string" || !Array.isArray(last.content)) return [];
  const results = (last.content as unknown as Array<Record<string, unknown>>).filter((block) => block.type === "tool_result");
  return results.map((block) => {
    // a result with pictures is a list of blocks; its text is the first one
    const blocks = Array.isArray(block.content) ? (block.content as Array<Record<string, unknown>>) : null;
    const content = typeof block.content === "string" ? block.content : String(blocks?.find((b) => b.type === "text")?.text ?? "");
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(content) as Record<string, unknown>;
    } catch {
      /* plain text */
    }
    return { content, is_error: block.is_error === true, json, images: blocks?.filter((b) => b.type === "image").length ?? 0 };
  });
}
