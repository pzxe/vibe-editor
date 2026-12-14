// Connects the person's own Claude Code to Vibe Editor, or disconnects it. Run by the installer
// (only when its box is ticked) and by the uninstaller. Uses Claude Code's own command; its
// settings files are never edited here.
import { execFile } from "node:child_process";
import { findClaudeCode } from "../engines/claude-code.ts";
import { allowOutside, forbidOutside } from "../outside/access.ts";

export const MCP_NAME = "vibe-editor";

const claude = (program: string, args: string[], env: NodeJS.ProcessEnv) =>
  new Promise<{ ok: boolean; output: string }>((resolve) => {
    execFile(program, args, { env, windowsHide: true, timeout: 60_000 }, (error, stdout, stderr) => resolve({ ok: !error, output: `${stdout}${stderr}`.trim() }));
  });

/** `server` is the program and arguments Claude Code should start. Returns what to tell the person. */
export async function connectClaudeCode(server: string[], dataDir: string, env: NodeJS.ProcessEnv = process.env): Promise<{ ok: boolean; message: string }> {
  const program = findClaudeCode(env);
  if (!program) return { ok: false, message: "Claude Code was not found on this computer, so nothing was connected." };
  // An earlier installation may have left an entry that points at an older place.
  await claude(program, ["mcp", "remove", "--scope", "user", MCP_NAME], env);
  const added = await claude(program, ["mcp", "add", "--scope", "user", MCP_NAME, "--", ...server], env);
  if (!added.ok) return { ok: false, message: `Claude Code refused the connection: ${added.output.slice(0, 500)}` };
  allowOutside(dataDir);
  return { ok: true, message: "Claude Code can now use Vibe Editor's tools, whenever Vibe Editor is running." };
}

export async function disconnectClaudeCode(dataDir: string, env: NodeJS.ProcessEnv = process.env): Promise<{ ok: boolean; message: string }> {
  // First the key: from here on the bridge answers nobody, whatever Claude Code says.
  forbidOutside(dataDir);
  const program = findClaudeCode(env);
  if (!program) return { ok: true, message: "Claude Code was not found; Vibe Editor no longer answers it." };
  const removed = await claude(program, ["mcp", "remove", "--scope", "user", MCP_NAME], env);
  return { ok: true, message: removed.ok ? "Claude Code is no longer connected to Vibe Editor." : "Claude Code was not connected." };
}
