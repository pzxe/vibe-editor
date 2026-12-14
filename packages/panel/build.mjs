// Builds the Premiere panel.
//
//   node build.mjs           dist/ (the plugin folder) and out/VibeEditor-<version>_PPRO.ccx
//
// A .ccx is a zip of the plugin folder with manifest.json at its top. It is installed by
// double-clicking it or with Adobe's installer agent, both of which belong to Creative Cloud
// Desktop. This script only makes the file; it installs nothing.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, "dist");

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, "icons"), { recursive: true });

await build({
  entryPoints: [path.join(here, "src/main.ts")],
  outfile: path.join(dist, "index.js"),
  bundle: true,
  format: "iife",
  target: "es2020",
  external: ["premierepro", "uxp", "fs", "os", "path"],
  logLevel: "info",
});

const manifest = JSON.parse(fs.readFileSync(path.join(here, "manifest.json"), "utf8"));
fs.copyFileSync(path.join(here, "manifest.json"), path.join(dist, "manifest.json"));
fs.copyFileSync(path.join(here, "index.html"), path.join(dist, "index.html"));

// The logo in the four sizes the manifest names.
for (const [name, size] of [["icon.png", 23], ["icon@2x.png", 46], ["plugin.png", 48], ["plugin@2x.png", 96]]) fs.copyFileSync(path.join(here, "..", "..", "assets", "brand", `icon-${size}.png`), path.join(dist, "icons", name));

// The panel that ships must work on any computer: no folder of this one may be inside it.
const bundle = fs.readFileSync(path.join(dist, "index.js"), "utf8");
const personal = [here, path.resolve(here, "..", ".."), process.env.USERPROFILE].filter(Boolean).flatMap((p) => [p, p.replace(/\\/g, "/"), p.replace(/\\/g, "\\\\")]);
const leaked = personal.find((p) => bundle.includes(p));
if (leaked) throw new Error(`The panel bundle contains a path from this computer: ${leaked}`);

const out = path.join(here, "out");
fs.mkdirSync(out, { recursive: true });
const ccx = path.join(out, `VibeEditor-${manifest.version}_PPRO.ccx`);
const zip = `${ccx}.zip`;
fs.rmSync(ccx, { force: true });
fs.rmSync(zip, { force: true });
execFileSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-a", "-c", "-f", zip, "-C", dist, "manifest.json", "index.html", "index.js", "icons"], { stdio: "inherit" });
fs.renameSync(zip, ccx);
console.log(`Built ${dist}\nPackaged ${ccx} (${(fs.statSync(ccx).size / 1024).toFixed(0)} KB). Not installed: see docs/REAL_PREMIERE_CHECKLIST.md`);
