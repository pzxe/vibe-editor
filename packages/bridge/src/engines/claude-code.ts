// Engine: the person's own Claude Code, run as it comes from Anthropic.
//
// Each reply starts the official, unmodified `claude` program in its print mode, connected to
// Vibe Editor's MCP server (tool-server.ts). Rules this engine holds itself to (decisions D25 to
// D27, D114 to D116):
// - it uses the sign-in Claude Code already has. It never reads, asks for, or passes on a
//   credential, and hides nothing from Claude Code;
// - it runs only when that sign-in is the person's Claude plan. With an API key or anything else
//   it refuses before anything is sent: there is no silent change of who pays;
// - Claude Code's own tools (shell, files, web) are all switched off;
// - the session may contain only Vibe's tools. If anything else shows up the turn is stopped;
// - the model is always set explicitly.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import type { EngineId } from "@vibe/protocol";
import type { Logger } from "../logger.ts";
import { claudeAccount } from "./sign-in.ts";
import type { ClaudeAccount, SignIn } from "./sign-in.ts";
import { serveTools } from "./tool-server.ts";
import { withSeed } from "./transcript.ts";
import { MAX_TOOL_ROUNDS, MODELS } from "./types.ts";
import type { Availability, Engine, TurnEnd, TurnInput } from "./types.ts";

const SERVER_NAME = "vibe";
const KEY_VARIABLE = "VIBE_TURN_KEY";
/** Claude Code gives up on a tool after five minutes unless the server says otherwise; speech and graphics can take longer. Stop still works at once. */
const TOOL_TIMEOUT_MS = 60 * 60_000;

/** The lines of `claude -p --output-format stream-json` this engine looks at. Others are passed over. */
export type CliMessage =
  | { type: "system"; subtype: "init"; session_id: string; model: string; claude_code_version?: string; apiKeySource?: string; tools: string[]; mcp_servers: Array<{ name: string; status?: string }> }
  | { type: "stream_event"; parent_tool_use_id: string | null; event: { type: string; delta?: { type: string; text?: string } } }
  | { type: "assistant"; parent_tool_use_id: string | null; message: { content: Array<{ type: string; text?: string }> } }
  | { type: "result"; subtype: string; is_error?: boolean; result?: string };

export interface CliRun {
  executable: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** what the person wrote; handed over on standard input, never on the command line */
  prompt: string;
  signal: AbortSignal;
}
/** Runs Claude Code and gives back its messages. Tests supply a stand-in. */
export type Cli = (run: CliRun) => AsyncIterable<CliMessage>;

export const runCli: Cli = async function* ({ executable, args, cwd, env, prompt, signal }) {
  const child = spawn(executable, args, { cwd, env, windowsHide: true, signal, stdio: ["pipe", "pipe", "pipe"] });
  let complaint = "";
  let failed: Error | null = null;
  const ended = new Promise<number | null>((resolve) => {
    child.once("error", (error) => {
      failed = error;
      resolve(null);
    });
    child.once("close", resolve);
  });
  child.stderr.on("data", (chunk: Buffer) => {
    complaint = (complaint + chunk.toString("utf8")).slice(-2000);
  });
  child.stdin.on("error", () => {});
  child.stdin.end(prompt);
  let finished = false;
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      if (line.trim() === "") continue;
      let message: CliMessage;
      try {
        message = JSON.parse(line) as CliMessage;
      } catch {
        continue; // not one of its messages
      }
      if (message.type === "result") finished = true;
      yield message;
    }
    const code = await ended;
    if (failed) throw failed;
    if (!finished) throw new Error(`Claude Code ended with code ${code}: ${complaint.trim()}`);
  } finally {
    if (child.exitCode === null) child.kill();
  }
};

export interface ClaudeCodeEngineOptions {
  /** Vibe's data folder; the session runs in an empty subfolder of it */
  dataDir: string;
  log: Logger;
  env?: NodeJS.ProcessEnv;
  /** for tests */
  cli?: Cli;
  /** for tests */
  account?: ClaudeAccount;
  /** for tests: path of the Claude Code executable, or null for "not installed" */
  executable?: string | null;
}

/**
 * Finds the installed Claude Code. Looks at VIBE_CLAUDE_CODE_PATH, then at every folder on PATH,
 * then where Anthropic's own installer puts it. Nothing here is specific to one computer.
 */
export function findClaudeCode(env: NodeJS.ProcessEnv = process.env): string | null {
  const override = env.VIBE_CLAUDE_CODE_PATH;
  if (override) return fs.existsSync(override) ? path.resolve(override) : null;
  const folders = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean);
  if (env.USERPROFILE) folders.push(path.join(env.USERPROFILE, ".local", "bin"));
  for (const folder of folders) {
    const candidates = [
      path.join(folder, "claude.exe"),
      // installed with npm: PATH holds a small launcher next to the real program
      path.join(folder, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"),
      ...(process.platform === "win32" ? [] : [path.join(folder, "claude")]),
    ];
    for (const candidate of candidates) {
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        /* not here */
      }
    }
  }
  return null;
}

/** Returns what the session exposes beyond Vibe's own tools. Empty means it is clean. */
export function foreignTools(init: { tools: string[]; mcp_servers: Array<{ name: string }> }, allowed: string[]): string[] {
  const servers = init.mcp_servers.map((server) => server.name).filter((name) => name !== SERVER_NAME).map((name) => `server "${name}"`);
  const tools = init.tools.filter((name) => !allowed.includes(name)).map((name) => `tool "${name}"`);
  return [...servers, ...tools];
}

const PROBLEM: Record<Exclude<SignIn["state"], "plan" | "other">, string> = {
  checking: "Checking how Claude Code is signed in…",
  "signed-out": "Claude Code is not signed in. Sign in with your own Claude account.",
  unknown: "Could not find out how Claude Code is signed in. Update Claude Code, then check again.",
};
const notThePlan = (source: string) => `Claude Code would not use your Claude plan but this: ${source}. Nothing was sent. Remove it, or choose Claude API yourself.`;

export class ClaudeCodeEngine implements Engine {
  readonly id: EngineId = "claude-code";
  readonly label = "Claude Code";
  readonly models = MODELS;
  readonly defaultModel = "claude-sonnet-5-5";
  /** what the last reply's session was made of; the integration test reports it */
  session: { version: string; credential: string; tools: number } | null = null;

  private readonly options: ClaudeCodeEngineOptions;
  private readonly executable: string | null;
  private readonly env: NodeJS.ProcessEnv;
  private readonly cli: Cli;
  private readonly account: ClaudeAccount | null;
  private sessionId: string | null = null;

  constructor(options: ClaudeCodeEngineOptions) {
    this.options = options;
    this.env = options.env ?? process.env;
    this.cli = options.cli ?? runCli;
    this.executable = options.executable !== undefined ? options.executable : findClaudeCode(this.env);
    this.account = options.account ?? (this.executable ? claudeAccount(this.executable, this.env) : null);
  }

  get detail(): string {
    const signIn = this.account?.current;
    return `Signed in with your Claude plan (${signIn?.state === "plan" ? signIn.plan : "Claude"}). Usage counts against that plan. No API key is used.`;
  }

  get canSignIn(): boolean {
    return this.account?.current.state === "signed-out";
  }

  availability(): Availability {
    if (!this.executable || !this.account) return { available: false, reason: "Claude Code is not installed on this computer (or is not on PATH)." };
    const signIn = this.account.current;
    if (signIn.state === "plan") return { available: true, reason: null };
    return { available: false, reason: signIn.state === "other" ? notThePlan(signIn.source) : PROBLEM[signIn.state] };
  }

  async refresh(): Promise<void> {
    const signIn = await this.account?.check();
    if (signIn) this.options.log.info("engine.code.sign_in", { state: signIn.state, ...(signIn.state === "other" ? { source: signIn.source } : {}) });
  }

  openSignIn(): void {
    this.account?.openSignIn();
  }

  reset(): void {
    this.sessionId = null;
  }

  async run(input: TurnInput): Promise<TurnEnd> {
    // Asked again for every reply: a key may have been set, or the sign-in ended, since the last one.
    await this.account?.check();
    const { available, reason } = this.availability();
    if (!available || !this.executable) return { kind: "error", message: reason ?? "Claude Code is not available." };
    if (input.signal.aborted) return { kind: "cancelled" };

    const cwd = path.join(this.options.dataDir, "claude-code-session");
    fs.mkdirSync(cwd, { recursive: true });
    const allowed = input.tools.map((tool) => `mcp__${SERVER_NAME}__${tool.name}`);
    const abort = new AbortController();
    const onAbort = () => abort.abort();
    input.signal.addEventListener("abort", onAbort, { once: true });
    const server = await serveTools(SERVER_NAME, input.tools);

    let end: TurnEnd | null = null;
    let streamedSinceLastMessage = false;
    try {
      const mcpFile = path.join(cwd, "mcp.json");
      const systemFile = path.join(cwd, "system.txt");
      // Claude Code fills the key in from its environment, so the file holds no secret.
      fs.writeFileSync(mcpFile, JSON.stringify({ mcpServers: { [SERVER_NAME]: { type: "http", url: server.url, headers: { Authorization: `Bearer \${${KEY_VARIABLE}}` }, timeout: TOOL_TIMEOUT_MS } } }));
      fs.writeFileSync(systemFile, input.system);
      const stream = this.cli({
        executable: this.executable,
        cwd,
        prompt: withSeed(input.seed, input.text),
        signal: abort.signal,
        env: { ...this.env, [KEY_VARIABLE]: server.key, ENABLE_CLAUDEAI_MCP_SERVERS: "false" }, // no account connectors
        args: [
          "--print",
          "--output-format", "stream-json",
          "--verbose",
          "--include-partial-messages",
          "--model", input.model,
          "--system-prompt-file", systemFile,
          "--mcp-config", mcpFile,
          "--strict-mcp-config", // only the server named in that file
          "--tools", "", // none of Claude Code's own tools
          "--allowedTools", `mcp__${SERVER_NAME}__*`,
          "--setting-sources", "", // no user, project or local settings
          "--max-turns", String(MAX_TOOL_ROUNDS),
          ...(this.sessionId ? ["--resume", this.sessionId] : []),
        ],
      });

      // Consumed in the background so that Stop takes effect at once, even if Claude Code is slow to exit.
      const consume = async () => {
        for await (const message of stream) {
          if (message.type === "system" && message.subtype === "init") {
            const foreign = foreignTools(message, allowed);
            const credential = message.apiKeySource ?? "none";
            this.session = { version: message.claude_code_version ?? "?", credential, tools: message.tools.length };
            this.options.log.info("engine.code.session", { model: message.model, version: message.claude_code_version, paidBy: credential === "none" ? "Claude plan" : credential, tools: message.tools.length, foreign: foreign.length });
            if (credential !== "none") {
              abort.abort();
              end = { kind: "error", message: notThePlan(credential) };
              break;
            }
            if (foreign.length > 0) {
              abort.abort();
              end = {
                kind: "error",
                message: `Stopped before Claude ran: this Claude Code session contains things Vibe Editor did not put there (${foreign.slice(0, 5).join(", ")}${foreign.length > 5 ? ", …" : ""}). They could change your project without your approval, so this engine will not run with them.`,
              };
              break;
            }
            if (input.tools.length > 0 && message.tools.length === 0) {
              abort.abort();
              end = { kind: "error", message: "Claude Code could not reach Vibe Editor's tools, so nothing was done. Try again." };
              break;
            }
            this.sessionId = message.session_id;
          } else if (message.type === "stream_event") {
            const { event } = message;
            if (message.parent_tool_use_id === null && event.type === "content_block_delta" && event.delta?.type === "text_delta") {
              streamedSinceLastMessage = true;
              input.onText(event.delta.text ?? "");
            }
          } else if (message.type === "assistant") {
            // Only when nothing was streamed for this message (older Claude Code): show it whole.
            if (!streamedSinceLastMessage && message.parent_tool_use_id === null) {
              for (const block of message.message.content) if (block.type === "text") input.onText(block.text ?? "");
            }
            if (message.message.content.some((block) => block.type === "text")) streamedSinceLastMessage = false;
          } else if (message.type === "result") {
            if (message.subtype === "success" && !message.is_error) end = { kind: "done" };
            else if (message.subtype === "error_max_turns") end = { kind: "stopped", message: "Stopped: the reply needed too many steps. Try asking for less at once." };
            else {
              const detail = message.result ?? "";
              end = { kind: "error", message: `Claude Code could not finish the reply.${detail ? ` It said: ${detail.slice(0, 300)}` : ""} If Claude Code is signed out, open it and sign in.` };
            }
          }
        }
      };
      const consuming = consume();
      consuming.catch(() => {});
      await Promise.race([consuming, new Promise<void>((resolve) => abort.signal.addEventListener("abort", () => resolve(), { once: true }))]);
    } catch (error) {
      if (!end && !input.signal.aborted) {
        this.options.log.warn("engine.code.error", { error: error as Error });
        end = { kind: "error", message: "Claude Code stopped unexpectedly. Check that it is installed, up to date and signed in. See the bridge log." };
      }
    } finally {
      input.signal.removeEventListener("abort", onAbort);
      server.close();
    }
    if (input.signal.aborted) return { kind: "cancelled" };
    return end ?? { kind: "error", message: "Claude Code ended without a reply." };
  }
}
