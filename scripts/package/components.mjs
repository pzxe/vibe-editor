// The two programs the installer brings along, so nobody has to install them separately.
// Each is one exact file, checked against its published SHA-256 before it is opened. Files are
// kept in .cache/components (not in the repository) and fetched only when they are missing.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const COMPONENTS = {
  node: {
    name: "Node.js",
    version: "26.15.0",
    license: "MIT, with the licences of what it includes",
    url: "https://nodejs.org/dist/v26.15.0/node-v26.15.0-win-x64.zip",
    sha256: "879421a4c4fc4c77a55c8e12ac1e1dadb3c4d4a52292d89d86a853468ba97f53",
    source: "https://github.com/nodejs/node/tree/v26.15.0",
  },
  ffmpeg: {
    name: "FFmpeg",
    version: "n9.1-7-gb19b76de55 (win64, LGPL, shared)",
    license: "LGPL",
    url: "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/ffmpeg-n9.1-7-gb19b76de55-win64-lgpl-shared-9.1.zip",
    sha256: "6a8af335105d39a89a4314b03d913e5e2d37a54301ba3c88e9d4a02b04fdced7",
    source: "https://github.com/FFmpeg/FFmpeg/tree/b19b76de55",
    buildScripts: "https://github.com/FFmpeg-Builds/FFmpeg-Builds/tree/autobuild-2026-11-30-12-45",
  },
};

const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** The unpacked component's folder. Downloads it first when it is not in the cache. */
export async function component(root, id) {
  const { name, url, sha256: expected } = COMPONENTS[id];
  const cache = path.join(root, ".cache", "components");
  fs.mkdirSync(cache, { recursive: true });
  const zip = path.join(cache, path.basename(new URL(url).pathname));
  if (!fs.existsSync(zip)) {
    console.log(`  downloading ${name}: ${url}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${name} could not be downloaded (${res.status}).`);
    fs.writeFileSync(`${zip}.part`, Buffer.from(await res.arrayBuffer()));
    fs.renameSync(`${zip}.part`, zip);
  }
  const found = sha256(zip);
  if (found !== expected) throw new Error(`${zip} is not the expected file (SHA-256 ${found}). Delete it and find out why before building.`);
  // unpacked afresh every time, so what is packaged is what was checked
  const dir = path.join(cache, id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  execFileSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-x", "-f", zip, "-C", dir, "--strip-components", "1"], { stdio: "inherit" });
  return dir;
}
