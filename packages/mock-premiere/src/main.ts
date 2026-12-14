// Runs the simulated Premiere as a process and connects it to the bridge.
// It always reports capabilities.simulated = true, and the interface shows that prominently.
//
// While it runs, type a command and press Enter to imitate a person working in Premiere:
//   play | pause | move | trim | remove | close | help
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { ExecutorSession } from "@vibe/executor-core";
import { BridgeClient } from "@vibe/protocol/client";
import { DEFAULT_PORT, ConnectResponseSchema } from "@vibe/protocol";
import { FEATURES_CEP, INTERNAL_CEP, SimulatedPremiere, mediaFromEnv } from "./model.ts";

const port = Number(process.env.VIBE_PORT ?? DEFAULT_PORT);
const dataDir = path.resolve(process.env.VIBE_DATA_DIR ?? ".vibe-data");
const keyFile = path.join(dataDir, "connect-key.txt");
const base = `http://127.0.0.1:${port}`;
const say = (text: string) => console.log(`[simulated premiere] ${text}`);

async function getToken(): Promise<string> {
  // The bridge leaves its key in the data folder just after it starts to answer.
  for (let i = 0; i < 20 && !fs.existsSync(keyFile); i++) await new Promise((r) => setTimeout(r, 250));
  const res = await fetch(`${base}/connect`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key: fs.readFileSync(keyFile, "utf8"), role: "executor", name: "Simulated Premiere" }),
  });
  if (!res.ok) throw new Error(`Could not connect (${res.status}): ${await res.text()}`);
  return ConnectResponseSchema.parse(await res.json()).token;
}

async function waitForBridge(): Promise<void> {
  for (;;) {
    try {
      if ((await fetch(`${base}/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

await waitForBridge();
const token = await getToken();
// VIBE_SIM_PANEL=cep: pretend to be the CEP panel, which can do more than the UXP one.
const premiere = new SimulatedPremiere({ media: mediaFromEnv(process.env.VIBE_SIM_MEDIA), ...(process.env.VIBE_SIM_PANEL === "cep" ? { features: FEATURES_CEP, internal: INTERNAL_CEP } : {}) });

const client: BridgeClient = new BridgeClient({
  url: `ws://127.0.0.1:${port}/ws`,
  token,
  onMessage: (message) => void session.onMessage(message),
  onStatus: (status, detail) => {
    say(`${status}${detail ? `: ${detail}` : ""}`);
    if (status === "rejected") process.exit(1);
  },
  onAuthenticated: () => session.onConnected(),
});
const session = new ExecutorSession({
  adapter: premiere,
  send: (message) => client.send(message),
  onError: (where, error) => say(`error in ${where}: ${error instanceof Error ? error.message : String(error)}`),
});
client.start();

// ---------- imitate a person editing ----------

const pick = () => {
  const clips = premiere.clips();
  return clips.find((c) => c.selected) ?? clips[Math.floor(Math.random() * clips.length)];
};

const commands: Record<string, () => void> = {
  play: () => premiere.play(),
  pause: () => premiere.pause(),
  move: () => {
    const c = pick();
    if (c) premiere.moveClip(c.id, Math.max(0, c.start + (Math.random() < 0.5 ? -2 : 2)));
    if (c) say(`moved "${c.name}"`);
  },
  trim: () => {
    const c = pick();
    if (c && c.end - c.start > 2) premiere.trimClipEnd(c.id, c.end - 1);
    if (c) say(`trimmed 1s off "${c.name}"`);
  },
  remove: () => {
    const c = pick();
    if (c) premiere.removeClip(c.id);
    if (c) say(`removed "${c.name}"`);
  },
  close: () => premiere.closeSequence(),
  help: () => say("commands: play, pause, move, trim, remove, close (move/trim/remove act on the selected clip, or a random one)"),
};

// Commands are also accepted from a pipe, so scripts and tests can drive the simulation.
if (process.stdin.isTTY) say("type 'help' for commands that imitate editing in Premiere");
{
  readline.createInterface({ input: process.stdin }).on("line", (line) => {
    const run = commands[line.trim().toLowerCase()];
    if (run) run();
    else if (line.trim()) say(`unknown command "${line.trim()}" (try: help)`);
  });
}
