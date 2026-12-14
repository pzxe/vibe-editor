// The small program Claude Code starts when the person has connected it to Vibe Editor.
// It speaks MCP on standard input and output, and passes every request to the running bridge,
// where the same checks, checkpoints and questions apply as in the chat. It decides nothing itself.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { BRIDGE_VERSION, loadConfig } from "./config.ts";
import type { ToolResult } from "./engines/types.ts";
import { readOutsideKey } from "./outside/access.ts";

const config = loadConfig();
const base = `http://127.0.0.1:${config.port}/api/outside`;

const NOT_RUNNING = "Vibe Editor is not running, so its tools are not available. Ask the person to start Vibe Editor from the Start menu, then try again.";
const STATUS = { name: "vibe_editor_status", description: "Says whether Vibe Editor is running and how many of its editing tools can be used.", inputSchema: { type: "object" as const, properties: {} }, annotations: { readOnlyHint: true } };

const INSTRUCTIONS = `Vibe Editor edits the sequence open in Adobe Premiere Pro on this computer.
Read the timeline (sequence_read) before any edit and again after it: clip ids change. Make only the changes the person asked for.
timeline_edit answers APPLIED, PARTLY APPLIED, FAILED or WAITING FOR THE PERSON. Waiting means nothing has changed: the person must answer in Vibe Editor's own chat window, not here. Tell them so, and read the timeline again once they say they have.
For work in Vibe Editor use only these tools. Do not mix in or fall back to tools of other Premiere extensions: their changes have no checkpoint here and cannot be undone from here.
Report only what a result says happened. When nothing is connected, or only the simulated Premiere is, say so.`;

interface Offered {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: "object" };
  readOnly: boolean;
}

async function ask<T>(path: string, body?: unknown): Promise<T | null> {
  const key = readOutsideKey(config.dataDir);
  if (!key) return null;
  try {
    const response = await fetch(`${base}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

const offered = async () => (await ask<{ tools?: Offered[] }>("/tools"))?.tools ?? null;
// The chat's Claude is told the answer by the bridge. From here nobody tells it, so it must look.
const ANSWERED_ELSEWHERE = "In this session you will NOT be told their answer. They press the button in Vibe Editor's own chat window; say so, then read the timeline again when they tell you they have.";
const said = (text: string, isError = false) => ({ content: [{ type: "text" as const, text }], isError });

const server = new Server({ name: "vibe-editor", version: BRIDGE_VERSION }, { capabilities: { tools: { listChanged: true } }, instructions: INSTRUCTIONS });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [STATUS, ...((await offered()) ?? []).map((tool) => ({ name: tool.name, title: tool.title, description: tool.description, inputSchema: tool.inputSchema, annotations: { title: tool.title, readOnlyHint: tool.readOnly } }))],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name === STATUS.name) {
    const tools = await offered();
    return tools ? said(`Vibe Editor is running. Tools available now: ${tools.length}.`) : said(NOT_RUNNING);
  }
  const result = await ask<ToolResult & { error?: string }>("/call", { name: request.params.name, input: request.params.arguments ?? {} });
  if (!result) return said(NOT_RUNNING, true);
  if (result.error !== undefined) return said(result.error, true);
  return { content: [{ type: "text" as const, text: result.text }, ...(result.text.includes("WAITING FOR THE PERSON") ? [{ type: "text" as const, text: ANSWERED_ELSEWHERE }] : []), ...(result.images ?? []).map((image) => ({ type: "image" as const, data: image.base64, mimeType: image.mime }))], isError: result.isError };
});

await server.connect(new StdioServerTransport());

// Which tools there are depends on whether Vibe Editor is running and what it is connected to.
let known = JSON.stringify((await offered())?.map((tool) => tool.name) ?? null);
setInterval(async () => {
  const now = JSON.stringify((await offered())?.map((tool) => tool.name) ?? null);
  if (now === known) return;
  known = now;
  await server.sendToolListChanged().catch(() => {});
}, 5000).unref();
