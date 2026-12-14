// "Try without Premiere": runs Vibe Editor together with a simulated Premiere, so the chat can
// be tried on a made-up timeline. Nothing here touches a real Premiere project.
// It keeps its data apart from the real thing, in %LOCALAPPDATA%\VibeEditor-demo.
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const env = {
  ...process.env,
  VIBE_DEV: "1",
  VIBE_OPEN_UI: process.env.VIBE_OPEN_UI ?? "1",
  VIBE_DATA_DIR: process.env.VIBE_DATA_DIR ?? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "VibeEditor-demo"),
};
console.log("Vibe Editor with a SIMULATED Premiere. No real project is touched.");
const children = [];
const run = (file, stdin) => {
  const child = spawn(process.execPath, [path.join(here, file)], { env, stdio: [stdin, "inherit", "inherit"] });
  child.on("exit", (exitCode) => {
    for (const other of children) if (other !== child) other.kill();
    process.exit(exitCode ?? 0);
  });
  children.push(child);
};
run("bridge.mjs", "ignore");
run("simulator.mjs", "inherit");
process.on("SIGINT", () => children.forEach((child) => child.kill()));
