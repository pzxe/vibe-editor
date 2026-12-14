// Where the Anthropic API key lives.
//
// The key is held by the bridge only. On disk it is encrypted with Windows DPAPI for the
// current Windows account, so the file is useless on another computer or to another user.
// It is never written to the log, the database, the settings file, the interface or the panel.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export interface SecretStore {
  /** false when secrets only last until the bridge stops */
  readonly persistent: boolean;
  get(name: string): string | null;
  set(name: string, value: string): void;
  delete(name: string): void;
}

export class MemorySecretStore implements SecretStore {
  readonly persistent = false;
  private values = new Map<string, string>();
  get(name: string): string | null {
    return this.values.get(name) ?? null;
  }
  set(name: string, value: string): void {
    this.values.set(name, value);
  }
  delete(name: string): void {
    this.values.delete(name);
  }
}

const powershell = () => path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

// The secret goes in on standard input and comes out on standard output: never on a command
// line (visible to other processes) and never in a temporary file.
const PROTECT =
  "Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd(); " +
  "[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($t),$null,'CurrentUser'))";
const UNPROTECT =
  "Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd().Trim(); " +
  "[Console]::Out.Write([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($t),$null,'CurrentUser')))";

function dpapi(script: string, input: string): string {
  const result = spawnSync(powershell(), ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], {
    input,
    encoding: "utf8",
    windowsHide: true,
    timeout: 20_000,
  });
  // Deliberately no detail in the message: stderr could echo the input.
  if (result.status !== 0 || typeof result.stdout !== "string") throw new Error("Windows could not encrypt or decrypt the stored secret.");
  return result.stdout.trim();
}

/** Secrets encrypted with DPAPI, one small file each, under <data dir>/secrets. */
export class DpapiSecretStore implements SecretStore {
  readonly persistent = true;
  private readonly dir: string;
  private cache = new Map<string, string | null>();

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, "secrets");
  }

  private file(name: string): string {
    if (!/^[a-z0-9-]{1,64}$/.test(name)) throw new Error("Invalid secret name.");
    return path.join(this.dir, `${name}.dpapi`);
  }

  get(name: string): string | null {
    if (this.cache.has(name)) return this.cache.get(name) ?? null;
    const file = this.file(name);
    let value: string | null = null;
    if (fs.existsSync(file)) {
      try {
        value = dpapi(UNPROTECT, fs.readFileSync(file, "utf8")) || null;
      } catch {
        value = null; // e.g. the file was copied from another computer; treated as no key
      }
    }
    this.cache.set(name, value);
    return value;
  }

  set(name: string, value: string): void {
    const file = this.file(name);
    const blob = dpapi(PROTECT, value);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(file, blob, { mode: 0o600 });
    this.cache.set(name, value);
  }

  delete(name: string): void {
    fs.rmSync(this.file(name), { force: true });
    this.cache.set(name, null);
  }
}

export function createSecretStore(dataDir: string): SecretStore {
  return process.platform === "win32" ? new DpapiSecretStore(dataDir) : new MemorySecretStore();
}

export const ANTHROPIC_KEY = "anthropic-api-key";
