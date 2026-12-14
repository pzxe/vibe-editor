// Development launcher: builds the interface if needed, then runs the bridge and the simulated
// Premiere together, with data kept in ./.vibe-data instead of your user profile.
// Open http://127.0.0.1:47600/ui/ with the link printed below.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = {
  ...process.env,
  VIBE_DEV: "1",
  VIBE_DATA_DIR: process.env.VIBE_DATA_DIR ?? path.join(root, ".vibe-data"),
};

if (!fs.existsSync(path.join(root, "packages", "ui", "dist", "index.html"))) {
  console.log("Building the interface…");
  const built = spawnSync("pnpm", ["build:ui"], { cwd: root, stdio: "inherit", shell: true });
  if (built.status !== 0) process.exit(built.status ?? 1);
}

const children = [];
const run = (name, cwd) => {
  const child = spawn(process.execPath, ["src/main.ts"], { cwd: path.join(root, "packages", cwd), env, stdio: "inherit" });
  child.on("exit", (code) => {
    console.log(`[${name}] exited with code ${code}`);
    for (const other of children) if (other !== child) other.kill();
    process.exit(code ?? 0);
  });
  children.push(child);
};

run("bridge", "bridge");
run("simulated premiere", "mock-premiere");

process.on("SIGINT", () => {
  for (const child of children) child.kill();
});
