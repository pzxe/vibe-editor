import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.ts";
import { KEY_FILE, startBridge } from "./server.ts";

const config = loadConfig();
const keyFile = path.join(config.dataDir, KEY_FILE);

/** The installed launcher asks for the chat to be opened in the default browser. */
function openUi(port: number, key: string): void {
  if (process.env.VIBE_OPEN_UI !== "1" || process.platform !== "win32") return;
  const explorer = path.join(process.env.SystemRoot ?? "C:\\Windows", "explorer.exe");
  spawn(explorer, [`http://127.0.0.1:${port}/ui/${key ? `#key=${key}` : ""}`], { detached: true, stdio: "ignore", windowsHide: true }).on("error", () => {}).unref();
}

/** Is the program that has our port another copy of Vibe Editor? */
const alreadyRunning = () =>
  fetch(`http://127.0.0.1:${config.port}/health`, { signal: AbortSignal.timeout(2000) })
    .then(async (response) => ((await response.json()) as { service?: string }).service === "vibe-bridge")
    .catch(() => false);

try {
  const bridge = await startBridge(config);
  console.log(`Vibe Editor is running. Its page: http://127.0.0.1:${bridge.port}/ui/#key=${bridge.key}`);
  console.log(`Data folder: ${config.dataDir}`);
  console.log("Keep this window open while you use Vibe Editor. Close it to stop.");
  openUi(bridge.port, bridge.key);
  const shutdown = () => {
    void bridge.stop().then(() => process.exit(0));
  };
  // Started without a window by "Vibe Editor.exe", which holds the other end of our input: when it
  // lets go, because Premiere was closed or it ended itself, we stop too.
  if (process.env.VIBE_STOP_WITH_STDIN === "1") {
    const stop = () => {
      setTimeout(() => process.exit(0), 8000).unref();
      shutdown();
    };
    process.stdin.on("end", stop).on("error", stop).resume();
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
} catch (error) {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "EADDRINUSE" && process.env.VIBE_OPEN_UI === "1" && (await alreadyRunning())) {
    console.log("Vibe Editor is already running. Opening it.");
    openUi(config.port, fs.existsSync(keyFile) ? fs.readFileSync(keyFile, "utf8").trim() : "");
    process.exit(0);
  }
  console.error(code === "EADDRINUSE" ? `Port ${config.port} is already in use. Vibe Editor is probably running already: look for its window, or close it first.` : error);
  process.exit(1);
}
