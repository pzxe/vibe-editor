// Builds and signs the CEP panel. Premiere loads only signed panels.
//
//   node scripts/package/sign-cep.mjs          → packages/panel/dist-cep/signed/com.vibeeditor.cep
//
// Signing needs Adobe's own command, ZXPSignCmd.exe, which is not part of this project and is
// never put in a release. Nothing here downloads it. It is looked for in VIBE_ZXPSIGN, then in
// .cache/components/zxpsign/. See docs/RELEASING.md.
//
// The key: VIBE_CEP_KEY (a .p12 file) with VIBE_CEP_KEY_PASSWORD. Without them a self-signed key
// is made once and kept in .cache/signing/, which is not in the repository. A panel may be
// self-signed. The key must never be published: whoever has it can sign in our name.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCep } from "../../packages/panel/build-cep.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ID = "com.vibeeditor.cep";
const YEARS = 10; // without a time stamp the signature ends with its key

export async function signedPanel() {
  const tool = [process.env.VIBE_ZXPSIGN, path.join(root, ".cache", "components", "zxpsign", "ZXPSignCmd.exe")].find((file) => file && fs.existsSync(file));
  if (!tool) throw new Error("The panel cannot be signed: Adobe's ZXPSignCmd.exe is not here (docs/RELEASING.md, \"Signing the panel\"). Premiere refuses an unsigned panel, so nothing was packaged.");
  // The password is an argument of the command; errors must not print it.
  const run = (args) => {
    try {
      return execFileSync(tool, args, { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      throw new Error(`ZXPSignCmd ${args[0]} failed: ${`${error.stdout ?? ""}${error.stderr ?? ""}`.trim().slice(0, 400)}`);
    }
  };

  let key = process.env.VIBE_CEP_KEY;
  let password = process.env.VIBE_CEP_KEY_PASSWORD;
  if (!key) {
    const dir = path.join(root, ".cache", "signing");
    key = path.join(dir, "panel.p12");
    const passwordFile = path.join(dir, "panel.password");
    if (!fs.existsSync(key) || !fs.existsSync(passwordFile)) {
      fs.mkdirSync(dir, { recursive: true });
      password = crypto.randomBytes(24).toString("hex");
      fs.rmSync(key, { force: true });
      run(["-selfSignedCert", "US", "None", "Vibe Editor contributors", "Vibe Editor", password, key, "-validityDays", String(YEARS * 365)]);
      fs.writeFileSync(passwordFile, password);
    }
    password = fs.readFileSync(passwordFile, "utf8");
  }
  if (!password) throw new Error("VIBE_CEP_KEY_PASSWORD is not set.");

  const unsigned = await buildCep();
  const dir = path.join(root, "packages", "panel", "dist-cep", "signed");
  const out = path.join(dir, ID);
  const archive = path.join(dir, "panel.zip");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  run(["-sign", unsigned, archive, key, password]);
  run(["-verify", archive]);
  execFileSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-x", "-f", archive, "-C", out]);
  if (!fs.existsSync(path.join(out, "META-INF", "signatures.xml"))) throw new Error("The signed panel has no signature. Nothing was packaged.");
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(`Signed: ${await signedPanel()} (not installed)`);
