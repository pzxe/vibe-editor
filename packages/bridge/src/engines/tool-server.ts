// Vibe Editor's MCP server for the chat: one reply, one server, gone when the reply ends.
//
// It listens on this computer only, on a port Windows picks, and answers only whoever has the
// random key made for this reply. Claude Code gets the address in a file and the key through its
// environment. The server outside Claude Code sessions use is mcp.ts; both end in the same tools.
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { runEngineTool, toolInputSchema } from "./tools.ts";
import type { EngineTool } from "./types.ts";

export interface ToolServer {
  url: string;
  key: string;
  /** names asked for so far; empty until Claude Code has looked */
  readonly listed: string[];
  close(): void;
}

export async function serveTools(name: string, tools: EngineTool[], keepAliveMs = 15_000): Promise<ToolServer> {
  const key = crypto.randomBytes(32).toString("base64url");
  const expected = Buffer.from(`Bearer ${key}`);
  const listed: string[] = [];
  let port = 0;

  const answer = () => {
    const mcp = new Server({ name, version: "1.0.0" }, { capabilities: { tools: {} } });
    mcp.setRequestHandler(ListToolsRequestSchema, () => {
      listed.splice(0, listed.length, ...tools.map((tool) => tool.name));
      return { tools: tools.map((tool) => ({ name: tool.name, title: tool.title, description: tool.description, inputSchema: toolInputSchema(tool) as { type: "object" }, annotations: { title: tool.title, readOnlyHint: tool.readOnly } })) };
    });
    mcp.setRequestHandler(CallToolRequestSchema, async (request) => {
      const tool = tools.find((candidate) => candidate.name === request.params.name);
      if (!tool) return { content: [{ type: "text" as const, text: "There is no such tool." }], isError: true };
      const result = await runEngineTool(tool, request.params.arguments);
      return { content: [{ type: "text" as const, text: result.text }, ...(result.images ?? []).map((image) => ({ type: "image" as const, data: image.base64, mimeType: image.mime }))], isError: result.isError };
    });
    return mcp;
  };

  const server = http.createServer(async (req, res) => {
    const given = Buffer.from(req.headers.authorization ?? "");
    // No browser page has business here, whatever it knows.
    if (req.headers.origin !== undefined || req.headers.host !== `127.0.0.1:${port}` || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      res.writeHead(403);
      return void res.end();
    }
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      return void res.end();
    }
    const mcp = answer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    // Some tools take minutes (recognising speech, drawing a graphic). A comment now and then keeps the line open.
    const alive = setInterval(() => {
      if (res.headersSent && !res.writableEnded) res.write(": working\n\n");
    }, keepAliveMs);
    res.on("close", () => {
      clearInterval(alive);
      void mcp.close();
    });
    try {
      await mcp.connect(transport);
      await transport.handleRequest(req, res);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  server.requestTimeout = 0;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    key,
    listed,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
