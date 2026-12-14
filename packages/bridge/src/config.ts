import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_PORT } from "@vibe/protocol";
import { findBrowser } from "@vibe/renderer";
import { findPython } from "./analysis/speech.ts";

export const BRIDGE_VERSION = "0.3.0";

export interface BridgeConfig {
  host: "127.0.0.1";
  port: number;
  dataDir: string;
  /** built UI to serve at /ui/ */
  uiDir: string;
  /** extra Origin values accepted besides the bridge's own (e.g. the UXP plugin origin, once known) */
  allowedOrigins: string[];
  authTimeoutMs: number;
  /** how long the bridge waits for the executor to answer a navigation command */
  commandTimeoutMs: number;
  /** how long the bridge waits for an approved plan (or a rollback) to finish */
  planTimeoutMs: number;
  logToConsole: boolean;
  /** an Anthropic API key from the bridge's environment (.env); used only when none is stored in Settings */
  environmentApiKey?: string;
  /** largest file the chat accepts as an attachment, in bytes */
  maxAttachmentBytes?: number;
  /** Rendering graphics. Left out (as tests do): none. `browser` is null when no Chrome or Edge was found. */
  graphics?: { browser: string | null };
  /** The asset library. Left out (as tests do): the library works but never searches the web. */
  assets?: { webSearch: boolean };
  /** Where the Premiere panel of this Windows account finds its key (see LocalKey). Left out: the panel cannot connect. */
  panelKeyFile?: string;
  /** repository.json: the project's GitHub repository */
  repositoryFile?: string;
  /** where the built-in workflow packs are; leave out for the ones that come with Vibe Editor */
  packsDir?: string;
  /** services/helpers.json: what can be downloaded on request. Left out (as tests do): nothing. */
  helpersFile?: string;
  /** services/extras.json: plugins and packs for Premiere. Left out (as tests do): none. */
  extrasFile?: string;
  /** Speech recognition. Left out (as tests do): none. */
  speech?: {
    /** the Python that has faster-whisper installed; null when no Python was found */
    python: string | null;
    /** services/analysis/transcribe.py */
    script: string;
    /** faster-whisper model name */
    model: string;
  };
}

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Where the files that come with Vibe Editor are (interface, templates, workflow packs, the
 * speech script). From source: the repository. In an installed copy the launcher sets
 * VIBE_RESOURCES to the install folder, which has the same things side by side.
 */
export function resources(env: NodeJS.ProcessEnv = process.env): { ui: string; packs: string; speechScript: string; helpers: string; extras: string; repository: string } {
  const installed = env.VIBE_RESOURCES?.trim();
  const root = installed ? path.resolve(installed) : path.resolve(here, "..", "..", "..");
  return {
    ui: installed ? path.join(root, "ui") : path.join(root, "packages", "ui", "dist"),
    packs: path.join(root, "tool-packs"),
    speechScript: path.join(root, "services", "analysis", "transcribe.py"),
    helpers: path.join(root, "services", "helpers.json"),
    extras: path.join(root, "services", "extras.json"),
    repository: path.join(root, "repository.json"),
  };
}

/** The few files the panel inside Premiere reads: where the program is, and the key to connect with. */
export const panelDir = (env: NodeJS.ProcessEnv = process.env) => path.join(env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), "VibeEditor");

export function defaultDataDir(): string {
  const base = process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
  return path.join(base, "VibeEditor");
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  const port = Number(env.VIBE_PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Invalid VIBE_PORT: ${env.VIBE_PORT}`);
  const dev = env.VIBE_DEV === "1";
  const files = resources(env);
  return {
    host: "127.0.0.1", // never configurable: the bridge must not be reachable from the network
    port,
    dataDir: env.VIBE_DATA_DIR ? path.resolve(env.VIBE_DATA_DIR) : defaultDataDir(),
    uiDir: files.ui,
    packsDir: files.packs,
    helpersFile: files.helpers,
    extrasFile: files.extras,
    repositoryFile: files.repository,
    // Not in development or the demo: the panel in the real Premiere must not connect to those by itself.
    panelKeyFile: dev ? undefined : path.join(panelDir(env), "panel-key.txt"),
    allowedOrigins: (env.VIBE_ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    authTimeoutMs: 5000,
    commandTimeoutMs: 5000,
    planTimeoutMs: 120_000,
    logToConsole: true,
    environmentApiKey: env.ANTHROPIC_API_KEY?.trim() || undefined,
    graphics: { browser: findBrowser(env) },
    assets: { webSearch: !/^(off|0|false|no)$/i.test((env.VIBE_ASSET_SEARCH ?? "").trim()) },
    speech: {
      python: findPython(env),
      script: files.speechScript,
      model: /^[\w.-]{1,64}$/.test(env.VIBE_WHISPER_MODEL?.trim() ?? "") ? env.VIBE_WHISPER_MODEL!.trim() : "small",
    },
  };
}
