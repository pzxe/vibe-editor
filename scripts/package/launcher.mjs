// Builds "Vibe Editor.exe" (packages/launcher) with the C# compiler that is part of Windows.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export function buildLauncher(out) {
  const compiler = path.join(process.env.SystemRoot ?? "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  if (!fs.existsSync(compiler)) throw new Error("The C# compiler of Windows (.NET Framework 4) was not found.");
  execFileSync(compiler, ["-nologo", "-target:winexe", "-platform:x64", "-codepage:65001", "-optimize+", "-warnaserror+", `-win32icon:${path.join(root, "assets", "brand", "icon.ico")}`, "-r:System.Windows.Forms.dll", "-r:System.Drawing.dll", "-r:System.Web.Extensions.dll", `-resource:${path.join(root, "packages", "launcher", "strings.json")},strings.json`, `-out:${out}`, path.join(root, "packages", "launcher", "VibeEditor.cs")], { stdio: "inherit" });
}

// Only when run by itself: the package build imports this file with arguments of its own.
if (process.argv[2] && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) buildLauncher(path.resolve(process.argv[2]));
