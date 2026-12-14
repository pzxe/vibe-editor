// Builds the CEP panel: dist-cep/com.vibeeditor.cep, the folder Premiere reads.
//
//   node build-cep.mjs
//
// It is not signed yet: scripts/package/sign-cep.mjs does that. Premiere refuses an unsigned
// panel, and nothing in this project switches that check off. This script installs nothing.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_PORT } from "@vibe/protocol";

const here = path.dirname(fileURLToPath(import.meta.url));

export async function buildCep(dist = path.join(here, "dist-cep", "com.vibeeditor.cep"), port = DEFAULT_PORT) {
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(path.join(dist, "CSXS"), { recursive: true });
  fs.mkdirSync(path.join(dist, "icons"));
  await build({
    entryPoints: [path.join(here, "cep", "relay.ts")],
    outfile: path.join(dist, "relay.js"),
    bundle: true,
    format: "iife",
    target: "chrome88",
    define: { __PANEL_PORT__: String(port) },
    logLevel: "warning",
  });
  for (const file of ["index.html", "host.jsx", "CSXS/manifest.xml"]) fs.copyFileSync(path.join(here, "cep", file), path.join(dist, file));
  fs.copyFileSync(path.join(here, "..", "..", "assets", "brand", "icon-23.png"), path.join(dist, "icons", "icon.png"));
  return dist;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(`Built ${await buildCep()} (not signed, not installed)`);
