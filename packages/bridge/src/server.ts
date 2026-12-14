// The Vibe Bridge: loopback-only HTTP + WebSocket server.
// Connecting, authenticated channels with roles, executor capability reporting, project snapshots,
// navigation, the execution pipeline (see plans/manager.ts), activity history, the chat and its
// attachments, static UI hosting.
import { createPacks } from "./packs/store.ts";
import { computerChecks, graphicsCard } from "./diagnostics.ts";
import { findPremiere, premiereSteps } from "./premiere/readiness.ts";
import type { PremiereFound } from "./premiere/readiness.ts";
import { CatalogSchema, createHelpers } from "./helpers/store.ts";
import type { Helpers } from "./helpers/store.ts";
import { ExtrasSchema, createExtras, openWithWindows, placeAsAdministrator } from "./extras/store.ts";
import type { Extras } from "./extras/store.ts";
import { createTexts } from "./texts/store.ts";
import type { Texts } from "./texts/store.ts";
import { outsideAllowed } from "./outside/access.ts";
import { runEngineTool, toolInputSchema } from "./engines/tools.ts";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { WebSocketServer } from "ws";
import { z } from "zod";
import { childEnv, drawPage } from "@vibe/renderer";
import type { WebSocket } from "ws";
import { PROTOCOL_VERSION, ConnectRequestSchema, parseClientMessage, serverMessage } from "@vibe/protocol";
import type { BridgeState, ExecutorCommand, ExecutorInfo, PremiereStep, Role, ServerMessage } from "@vibe/protocol";
import { LocalKey, TokenStore, isAllowedHost, isAllowedOrigin } from "./auth.ts";
import { BRIDGE_VERSION } from "./config.ts";
import type { BridgeConfig } from "./config.ts";
import { ContextStore } from "./context/store.ts";
import { HistoryStore } from "./history/store.ts";
import { createLogger } from "./logger.ts";
import type { Logger } from "./logger.ts";
import { PlanManager, Refusal } from "./plans/manager.ts";
import { allowed } from "./registry/tools.ts";
import type { CommandOutcome } from "./plans/manager.ts";
import { ChatService } from "./chat/service.ts";
import { ClaudeApiEngine } from "./engines/claude-api.ts";
import { ClaudeCodeEngine, findClaudeCode } from "./engines/claude-code.ts";
import type { Engine } from "./engines/types.ts";
import type { Draw } from "./engines/more-tools.ts";
import { createSecretStore } from "./secrets/store.ts";
import type { SecretStore } from "./secrets/store.ts";
import { Feedback, FeedbackError, IssueSchema, logForReport, readRepository } from "./feedback/github.ts";
import { AttachmentError, AttachmentStore } from "./attachments/store.ts";
import { createGraphics } from "./graphics/store.ts";
import type { Graphics } from "./graphics/store.ts";
import { createAssets } from "./assets/library.ts";
import type { Assets } from "./assets/library.ts";
import { createTranscripts } from "./analysis/corrections.ts";
import { Exports } from "./analysis/subtitles.ts";
import { createSpeech } from "./analysis/speech.ts";
import type { Speech } from "./analysis/speech.ts";
import { createMedia, findFfmpeg } from "./media/ffmpeg.ts";
import type { Media } from "./media/ffmpeg.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
  ".woff2": "font/woff2",
};

interface Client {
  id: string;
  socket: WebSocket;
  role: Role | null; // null until authenticated
  name: string;
}

/**
 * Largest single message accepted. The biggest real one is Premiere's description of the open
 * sequence: about 0.7 MB per thousand clips, so this allows roughly 60,000 clips.
 */
const MAX_MESSAGE_BYTES = 48 * 1024 * 1024;

const TranscriptEditSchema = z.union([
  z.object({ lines: z.array(z.object({ from: z.number(), to: z.number(), text: z.string().max(5000) })).min(1).max(5000) }).strict(),
  z.object({ reset: z.literal(true) }).strict(),
]);

/** Opens the folder of a file Vibe Editor wrote, with the file selected. */
function showInFolder(file: string): void {
  // Explorer wants the quotes inside its own argument. The name was made by us and holds none.
  spawn("explorer.exe", [`/select,"${file}"`], { windowsVerbatimArguments: true, detached: true, stdio: "ignore", env: childEnv() }).on("error", () => {}).unref();
}

const drawWith = (browser: string): Draw => (html, kind, size) => drawPage(browser, html, kind, size);

/** Opens an address in the person's own browser. Only ever called with addresses made by us. */
function openInBrowser(url: string): void {
  spawn(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "rundll32.exe"), ["url.dll,FileProtocolHandler", url], { detached: true, stdio: "ignore", env: childEnv() }).on("error", () => {}).unref();
}

/** in the data folder, while the program runs */
export const KEY_FILE = "connect-key.txt";

export interface Bridge {
  readonly port: number;
  /** what a program of this Windows account connects with */
  readonly key: string;
  readonly tokens: TokenStore;
  state(): BridgeState;
  /** The execution pipeline. Engines hand it operations; it decides what runs at once and what waits for the person. */
  readonly plans: PlanManager;
  readonly history: HistoryStore;
  /** the timeline as last received from Premiere */
  readonly context: ContextStore;
  readonly chat: ChatService;
  /** step by step, whether the real Premiere can be worked with */
  premiereReadiness(): Promise<PremiereStep[]>;
  /** null when speech recognition is not set up */
  speech: Speech | null;
  /** null when graphics cannot be rendered on this computer */
  graphics: Graphics | null;
  assets: Assets | null;
  stop(): Promise<void>;
}

/** Replacements for tests. In normal use the bridge builds both engines and the Windows key store itself. */
export interface BridgeOverrides {
  engines?: (apiKey: () => string | null) => Engine[];
  /** footage tools; null means "FFmpeg is not installed". Left out: look for FFmpeg on this computer. */
  media?: Media | null;
  /** rendering graphics; null means "not available". Left out: use what the configuration names. */
  graphics?: Graphics | null;
  /** the asset library; null means "none". Left out: a library in the data folder. */
  assets?: Assets | null;
  /** speech recognition; null means "not set up". Left out: use what the configuration names. */
  speech?: Speech | null;
  secrets?: SecretStore;
  /** shows a file in its folder. Left out: Windows Explorer does. */
  showFile?: (file: string) => void;
  /** opens an address in the browser. Left out: Windows does. */
  openUrl?: (url: string) => void;
  /** asks GitHub. Left out: the real one. */
  github?: typeof fetch;
  /** what Windows says about Premiere. Left out: ask it. */
  findPremiere?: () => Promise<PremiereFound>;
  /** what can be downloaded on request; null means "nothing". Left out: what services/helpers.json lists. */
  helpers?: Helpers | null;
  /** texts made for Premiere; left out: from this computer's own Basic Title template */
  texts?: Texts;
  /** plugins for Premiere; null means none. Left out: what services/extras.json lists. */
  extras?: ((onChange: () => void) => Extras) | null;
  /** draws pages for files; null means "cannot". Left out: the browser found on this computer does. */
  draw?: Draw | null;
}

export async function startBridge(config: BridgeConfig, injectedLogger?: Logger, overrides: BridgeOverrides = {}): Promise<Bridge> {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const log = injectedLogger ?? createLogger({ dir: path.join(config.dataDir, "logs"), console: config.logToConsole });
  const tokens = new TokenStore(config.dataDir);
  const startedAt = new Date().toISOString();
  const clients = new Set<Client>();
  let executor: { client: Client; info: ExecutorInfo } | null = null;
  const context = new ContextStore();
  /** what Premiere answered when it could not be read; null while reading works */
  let trouble: string | null = null;
  const pendingCommands = new Map<string, { resolve: (outcome: CommandOutcome) => void; timer: ReturnType<typeof setTimeout> }>();
  const history = new HistoryStore(config.dataDir);
  let port = config.port;
  const localKey = new LocalKey();
  const keyFiles = [path.join(config.dataDir, KEY_FILE), ...(config.panelKeyFile ? [config.panelKeyFile] : [])];

  const state = (): BridgeState => ({
    bridge: { version: BRIDGE_VERSION, startedAt, protocol: PROTOCOL_VERSION },
    executor: executor ? executor.info : null,
    uiClients: [...clients].filter((c) => c.role === "ui").length,
  });

  const send = (client: Client, message: ServerMessage) => {
    if (client.socket.readyState === client.socket.OPEN) client.socket.send(JSON.stringify(message));
  };
  const broadcastToUi = (message: ServerMessage) => {
    for (const client of clients) if (client.role === "ui") send(client, message);
  };
  const broadcastState = () => broadcastToUi(serverMessage("state", state()));
  const snapshotMessage = () => serverMessage("snapshot", { snapshot: context.snapshot, dirty: context.dirty, receivedAt: context.receivedAt });
  const broadcastSnapshot = () => broadcastToUi(snapshotMessage());

  /** Sends a command to the executor and resolves with its answer. Never rejects. */
  const runCommand = (command: ExecutorCommand, timeoutMs: number) =>
    new Promise<CommandOutcome & { code?: string }>((resolve) => {
      if (!executor) return resolve({ ok: false, code: "no_executor", error: "Premiere is not connected." });
      const commandId = crypto.randomUUID();
      const timer = setTimeout(() => {
        pendingCommands.delete(commandId);
        resolve({ ok: false, code: "command_timeout", error: "Premiere did not respond." });
      }, timeoutMs);
      pendingCommands.set(commandId, { resolve, timer });
      send(executor.client, serverMessage("executor.command", { commandId, command }));
    });

  /** Navigation: forwards the command and reports failure back to the UI that asked. */
  const sendCommand = async (requester: Client, command: ExecutorCommand) => {
    const outcome = await runCommand(command, config.commandTimeoutMs);
    if (!outcome.ok) send(requester, serverMessage("error", { code: outcome.code ?? "command_failed", message: outcome.error ?? "Premiere could not do that." }));
  };

  const broadcastPlans = () => {
    broadcastToUi(serverMessage("plans", { plans: plans.pending() }));
    broadcastToUi(serverMessage("history", { records: history.recent(100) }));
    chat.syncConfirms();
  };
  const toolsMessage = () => serverMessage("tools", { tools: chat.tools() });

  const plans = new PlanManager({
    context,
    history,
    log,
    capabilities: () => allowed(executor?.info.capabilities ?? null, chat.internalAllowed),
    internal: () => chat.internalAllowed,
    runCommand,
    planTimeoutMs: config.planTimeoutMs,
    onChange: broadcastPlans,
  });

  // ---------- AI engines and chat. Engines are never handed runCommand: they change the timeline only through the pipeline above. ----------
  const attachments = new AttachmentStore(config.dataDir, config.maxAttachmentBytes);
  const ffmpeg = overrides.media === undefined ? findFfmpeg() : null;
  const media: Media | null = overrides.media !== undefined ? overrides.media : ffmpeg ? createMedia(ffmpeg) : null;
  log.info("media.tools", { available: media !== null });
  // Graphics need FFmpeg to encode and an installed Chrome or Edge to draw.
  const graphics: Graphics | null =
    overrides.graphics !== undefined ? overrides.graphics : ffmpeg && config.graphics?.browser ? createGraphics({ dataDir: config.dataDir, browser: config.graphics.browser, ffmpeg: ffmpeg.ffmpeg, log }) : null;
  log.info("graphics.renderer", { available: graphics !== null });
  const assets: Assets | null = overrides.assets !== undefined ? overrides.assets : createAssets({ dataDir: config.dataDir, media, log, webSearch: config.assets?.webSearch ?? false });
  log.info("assets.library", { assets: assets?.list().length ?? 0, webSearch: assets?.webSearch ?? false });
  // Downloaded only when the person asks for them, under Settings, This computer.
  const helpers: Helpers | null =
    overrides.helpers !== undefined
      ? overrides.helpers
      : config.helpersFile && fs.existsSync(config.helpersFile)
        ? createHelpers({
            dataDir: config.dataDir,
            catalog: CatalogSchema.parse(JSON.parse(fs.readFileSync(config.helpersFile, "utf8"))),
            log,
            onChange: () => void sendComputer(),
            changed: async (id) => {
              const works = id === "speech" ? ((await speech?.recheck()) ?? false) : true;
              chat.refreshStatus();
              return works;
            },
            release: () => speech?.stop(),
          })
        : null;
  // Plugins and packs by other makers, each from its maker's own release page when the person asks for it.
  const extras: Extras | null =
    overrides.extras !== undefined
      ? (overrides.extras?.(() => sendExtras()) ?? null)
      : config.extrasFile && fs.existsSync(config.extrasFile)
        ? createExtras({
            dataDir: config.dataDir,
            items: ExtrasSchema.parse(JSON.parse(fs.readFileSync(config.extrasFile, "utf8"))).items,
            log,
            onChange: () => sendExtras(),
            place: placeAsAdministrator(config.dataDir, process.env.VIBE_RESOURCES ? path.join(path.resolve(process.env.VIBE_RESOURCES), "app", "setup.mjs") : path.join(import.meta.dirname, "setup", "main.ts")),
            openWith: openWithWindows,
          })
        : null;
  const sendExtras = (client?: Client) => {
    const message = serverMessage("extras", { items: extras?.list() ?? [] });
    if (client) send(client, message);
    else broadcastToUi(message);
  };
  const speechHelper = () => {
    const dir = helpers?.dir("speech");
    return dir ? { python: path.join(dir, "python", "python.exe"), model: path.join(dir, "model") } : null;
  };
  /** The large speech model: downloaded on request, or already there because the person's own Python has used it. */
  const accurateModel = (): string | null => {
    const dir = helpers?.dir("speech-accurate");
    if (dir) return path.join(dir, "model");
    const cache = path.join(process.env.HF_HOME ?? path.join(os.homedir(), ".cache", "huggingface"), "hub", "models--Systran--faster-whisper-large-v3", "snapshots");
    const found = fs.existsSync(cache) ? fs.readdirSync(cache).find((name) => fs.existsSync(path.join(cache, name, "model.bin"))) : undefined;
    return found ? path.join(cache, found) : null;
  };
  // Speech recognition needs FFmpeg to prepare the sound, and a Python with faster-whisper. It is checked in the background.
  const speech: Speech | null =
    overrides.speech !== undefined ? overrides.speech : media && config.speech ? createSpeech({ ...config.speech, helper: speechHelper, accurate: accurateModel, dataDir: config.dataDir, media, log }) : null;
  const secrets = overrides.secrets ?? createSecretStore(config.dataDir);
  const repository = readRepository(config.repositoryFile);
  const openUrl = overrides.openUrl ?? openInBrowser;
  const feedback = new Feedback({ repository, secrets, log, open: openUrl, version: BRIDGE_VERSION, fetch: overrides.github });
  /** The pages the interface may open, by name. It cannot name an address. */
  const PAGES: Record<string, string | null> = {
    repository: feedback.url,
    issues: feedback.url && `${feedback.url}/issues`,
    profile: repository.owner && `https://github.com/${repository.owner}`,
    device: "https://github.com/login/device",
    claudeCode: "https://code.claude.com/docs/en/quickstart",
  };
  const apiKey = (): string | null => chat.apiKey();
  const engines = overrides.engines?.(apiKey) ?? [...(repository.inChatClaudeCode ? [new ClaudeCodeEngine({ dataDir: config.dataDir, log })] : []), new ClaudeApiEngine({ apiKey, log })];
  // Workflow packs: the built-in ones ship in the repository's tool-packs folder; the person's own go in the data folder.
  const packs = createPacks({ builtInDir: config.packsDir ?? path.resolve(import.meta.dirname, "../../../tool-packs"), userDir: path.join(config.dataDir, "packs"), stateFile: path.join(config.dataDir, "packs.json"), log });
  const transcripts = createTranscripts(config.dataDir);
  const texts = overrides.texts ?? createTexts({ dataDir: config.dataDir });
  const exported = new Exports(config.dataDir);
  const chat: ChatService = new ChatService({
    engines,
    secrets,
    environmentKey: config.environmentApiKey ?? null,
    settingsFile: path.join(config.dataDir, "settings.json"),
    context,
    plans,
    history,
    attachments,
    media,
    speech,
    graphics,
    assets,
    extras,
    texts,
    transcripts,
    exports: exported,
    packs,
    canDownloadSpeech: () => helpers?.list().some((helper) => helper.id === "speech-accurate") ?? false,
    capabilities: () => allowed(executor?.info.capabilities ?? null, chat?.internalAllowed ?? true),
    premiere: () => executor?.info.capabilities ?? null,
    // Only these three, and none of them changes the project.
    look: {
      project: () => runCommand({ name: "project.read" }, 60_000),
      frame: (seconds, file) => runCommand({ name: "frame.write", seconds, file }, 60_000),
      play: (playing) => runCommand({ name: "playback.set", playing }, config.commandTimeoutMs),
    },
    draw: overrides.draw !== undefined ? overrides.draw ?? undefined : config.graphics?.browser ? drawWith(config.graphics.browser) : undefined,
    log,
    onChat: (chatState) => broadcastToUi(serverMessage("chat", chatState)),
    onDelta: (itemId, text) => broadcastToUi(serverMessage("chat.delta", { itemId, text })),
    onEngine: (status) => {
      broadcastToUi(serverMessage("engine", status));
      // the same things (speech found, a workflow switched) decide which tools can be used
      broadcastToUi(toolsMessage());
    },
  });

  const premiereReadiness = async () => premiereSteps(await (overrides.findPremiere ?? findPremiere)(), { executor: executor?.info ?? null, snapshot: context.snapshot, trouble });

  /** What was found on this computer, and the downloads: to one client, or to everyone looking. */
  const sendComputer = async (client?: Client) => {
    const message = serverMessage("computer", {
      checks: computerChecks({
        version: BRIDGE_VERSION,
        executor: executor?.info ?? null,
        claudeCode: repository.inChatClaudeCode ? findClaudeCode() !== null : null,
        ffmpeg: media !== null,
        browser: !!config.graphics?.browser,
        speech: speech?.available() ?? false,
        gpu: await graphicsCard(),
      }),
      premiere: await premiereReadiness(),
      helpers: helpers?.list() ?? [],
    });
    if (client) send(client, message);
    else broadcastToUi(message);
  };

  // Changes cut short by the bridge stopping last time: on record as "outcome unknown", and shown.
  const interrupted = history.recoverInterrupted();
  if (interrupted.length > 0) {
    log.warn("history.interrupted", { count: interrupted.length });
    chat.reportInterrupted(interrupted);
  }

  /** Runs something the person asked for and tells them how it went. Refusals are expected, not errors. */
  const attempt = async (client: Client, action: () => Promise<string | void> | string | void) => {
    try {
      const message = await action();
      if (message) send(client, serverMessage("notice", { message }));
    } catch (error) {
      if (error instanceof Refusal) return send(client, serverMessage("error", { code: error.code, message: error.message }));
      log.error("plan.error", { error: error as Error });
      send(client, serverMessage("error", { code: "internal_error", message: "Something went wrong in the bridge. See the bridge log." }));
    }
  };

  // ---------- HTTP ----------

  const json = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.end(JSON.stringify(body));
  };

  const readJson = (req: http.IncomingMessage, limit = 64 * 1024) =>
    new Promise<unknown>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;
      req.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > limit) {
          reject(new Error("body too large"));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch (error) {
          reject(error);
        }
      });
      req.on("error", reject);
    });

  const serveUi = (res: http.ServerResponse, urlPath: string) => {
    const relative = urlPath === "/ui" || urlPath === "/ui/" ? "index.html" : urlPath.slice("/ui/".length);
    const root = path.resolve(config.uiDir);
    const file = path.resolve(root, relative);
    // containment check after normalisation: no escaping the UI folder
    if (file !== root && !file.startsWith(root + path.sep)) return json(res, 403, { error: "forbidden" });
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      if (relative === "index.html") {
        res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("The Vibe Editor interface has not been built yet. Run: pnpm build:ui");
      }
      return json(res, 404, { error: "not found" });
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      // The UI may only talk to this bridge. Only pages from this computer may show it in a frame: the
      // Premiere panel is one (packages/panel/cep). No website can, and no such page may connect to the bridge itself.
      "Content-Security-Policy": `default-src 'self'; connect-src 'self' ws://127.0.0.1:${port} ws://localhost:${port}; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors ${["'self'", "file:", ...config.allowedOrigins.filter((origin) => /^[a-z][a-z0-9+.-]*:\/\/[\w.:-]+$/i.test(origin))].join(" ")}`,
    });
    fs.createReadStream(file).pipe(res);
  };

  const bearer = (req: http.IncomingMessage) => {
    const header = req.headers.authorization ?? "";
    const match = /^Bearer (.+)$/.exec(header);
    return match?.[1] ? tokens.verify(match[1]) : null;
  };

  const server = http.createServer(async (req, res) => {
    try {
      if (!isAllowedHost(req.headers.host, port)) return json(res, 403, { error: "bad host" });
      const origin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
      if (!isAllowedOrigin(origin, port, config.allowedOrigins)) {
        log.warn("http.origin_rejected", { origin, path: req.url });
        return json(res, 403, { error: "origin not allowed" });
      }
      const url = new URL(req.url ?? "/", `http://${req.headers.host}`);

      if (req.method === "GET" && url.pathname === "/health") {
        return json(res, 200, { ok: true, service: "vibe-bridge", version: BRIDGE_VERSION, protocol: PROTOCOL_VERSION });
      }
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/ui")) {
        res.writeHead(302, { Location: "/ui/" });
        return res.end();
      }
      if (req.method === "GET" && url.pathname.startsWith("/ui/")) {
        return serveUi(res, decodeURIComponent(url.pathname));
      }
      // No code to type: whoever connects shows the key we left in a file (see LocalKey).
      if (req.method === "POST" && url.pathname === "/connect") {
        const parsed = ConnectRequestSchema.safeParse(await readJson(req).catch(() => null));
        if (!parsed.success) return json(res, 400, { error: "invalid request" });
        const { role, name } = parsed.data;
        if (!localKey.matches(parsed.data.key)) {
          log.warn("connect.refused", { role, name });
          return json(res, 401, { error: "wrong key" });
        }
        log.info("connect.ok", { role, name });
        // The Premiere panel is the executor and shows the chat: it connects both halves at once.
        const uiToken = role === "executor" && parsed.data.withUi ? tokens.issue("ui", name) : undefined;
        return json(res, 200, { token: tokens.issue(role, name), role, ...(uiToken ? { uiToken } : {}) });
      }
      if (url.pathname === "/api/about" || url.pathname === "/api/open" || url.pathname.startsWith("/api/feedback/")) {
        if (bearer(req)?.role !== "ui") return json(res, 401, { error: "unauthorized" });
        const about = () => ({ version: BRIDGE_VERSION, owner: repository.owner, repository: feedback.url, github: feedback.state() });
        if (req.method === "GET" && url.pathname === "/api/about") return json(res, 200, about());
        if (req.method === "GET" && url.pathname === "/api/feedback/log") return json(res, 200, { log: logForReport(config.dataDir) });
        if (req.method !== "POST") return json(res, 405, { error: "method not allowed" });
        const body = await readJson(req, 2 * 1024 * 1024).catch(() => null);
        try {
          if (url.pathname === "/api/open") {
            const name = String((body as { page?: unknown } | null)?.page);
            const page = Object.hasOwn(PAGES, name) ? PAGES[name] : null;
            if (!page) return json(res, 404, { error: "not found" });
            openUrl(page);
            return json(res, 200, { ok: true });
          }
          if (url.pathname === "/api/feedback/signin") {
            await feedback.signIn();
            return json(res, 200, about());
          }
          if (url.pathname === "/api/feedback/signout") {
            feedback.signOut();
            return json(res, 200, about());
          }
          if (url.pathname === "/api/feedback/send") {
            const issue = IssueSchema.safeParse(body);
            if (!issue.success) return json(res, 400, { error: "Write a title of at least three letters." });
            const host = executor ? `Premiere Pro ${executor.info.host.version}${executor.info.capabilities.simulated ? " (simulated)" : ""}` : "Premiere not connected";
            return json(res, 200, await feedback.send(issue.data, `Vibe Editor ${BRIDGE_VERSION} · ${host} · Windows ${os.release()}`));
          }
        } catch (error) {
          if (!(error instanceof FeedbackError)) throw error;
          return json(res, 502, { error: error.message });
        }
        return json(res, 404, { error: "not found" });
      }
      if (req.method === "GET" && url.pathname === "/api/state") {
        if (!bearer(req)) return json(res, 401, { error: "unauthorized" });
        return json(res, 200, state());
      }
      // The person's own Claude Code, through the small program in mcp.ts. Closed unless they switched it on.
      if (url.pathname.startsWith("/api/outside/")) {
        if (!outsideAllowed(config.dataDir, req.headers.authorization)) return json(res, 401, { error: "unauthorized" });
        const offered = chat.outsideTools();
        if (req.method === "GET" && url.pathname === "/api/outside/tools") {
          return json(res, 200, { tools: offered.map((tool) => ({ name: tool.name, title: tool.title, description: tool.description, inputSchema: toolInputSchema(tool), readOnly: tool.readOnly })) });
        }
        if (req.method === "POST" && url.pathname === "/api/outside/call") {
          const body = (await readJson(req, 1024 * 1024).catch(() => null)) as { name?: unknown; input?: unknown } | null;
          const tool = offered.find((candidate) => candidate.name === body?.name);
          if (!tool) return json(res, 404, { error: "That tool is not available right now." });
          return json(res, 200, await runEngineTool(tool, body?.input));
        }
      }
      // Attachments: the paired interface uploads a file, then names it by id in a chat message.
      if (req.method === "POST" && url.pathname === "/api/attachments") {
        if (bearer(req)?.role !== "ui") return json(res, 401, { error: "unauthorized" });
        let name = "file";
        try {
          name = decodeURIComponent(String(req.headers["x-vibe-filename"] ?? "file"));
        } catch {
          /* keep the default name */
        }
        try {
          const attachment = await attachments.save(name, String(req.headers["content-type"] ?? ""), req);
          log.info("attachment.saved", { id: attachment.id, kind: attachment.kind, size: attachment.size });
          return json(res, 200, { attachment });
        } catch (error) {
          if (!(error instanceof AttachmentError)) throw error;
          // the rest of an oversized upload is not read
          res.setHeader("Connection", "close");
          return json(res, error.status, { error: error.message });
        }
      }
      const preview = /^\/api\/attachments\/([\w-]{1,64})$/.exec(url.pathname);
      if (req.method === "GET" && preview) {
        if (bearer(req)?.role !== "ui") return json(res, 401, { error: "unauthorized" });
        const attachment = attachments.get(preview[1]!);
        const file = attachments.file(preview[1]!);
        if (!attachment || !file) return json(res, 404, { error: "not found" });
        res.writeHead(200, {
          // Only pictures, video and sound are served under their own type; anything else is plain bytes, so it can never run as a page.
          "Content-Type": (attachment.kind === "image" || attachment.kind === "video" || attachment.kind === "audio") && attachment.mime.startsWith(`${attachment.kind}/`) ? attachment.mime : "application/octet-stream",
          "Content-Length": attachment.size,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "sandbox; default-src 'none'",
          "Content-Disposition": "attachment",
        });
        return void fs.createReadStream(file).pipe(res);
      }
      // The small copy of a rendered graphic, for the chat. Made by the bridge itself, so it is always an MP4.
      const graphicPreview = /^\/api\/graphics\/(gfx-[a-z0-9]{6,32})\/preview$/.exec(url.pathname);
      if (req.method === "GET" && graphicPreview) {
        if (bearer(req)?.role !== "ui") return json(res, 401, { error: "unauthorized" });
        const file = graphics?.preview(graphicPreview[1]!);
        if (!file) return json(res, 404, { error: "not found" });
        res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": fs.statSync(file).size, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'" });
        return void fs.createReadStream(file).pipe(res);
      }
      // A small picture of an asset or search result, or its sound, for the chat. Fetched by the bridge, so the interface never talks to the web itself.
      const assetPreview = /^\/api\/assets\/((?:ast|res)-[a-z0-9]{6,32})\/preview$/.exec(url.pathname);
      if (req.method === "GET" && assetPreview) {
        if (bearer(req)?.role !== "ui") return json(res, 401, { error: "unauthorized" });
        const preview = await assets?.preview(assetPreview[1]!);
        if (!preview) return json(res, 404, { error: "not found" });
        // Only pictures and sound are ever served here, each under the type its first bytes showed.
        if (!/^(image\/(jpeg|png)|audio\/(mpeg|wav))$/.test(preview.mime)) return json(res, 404, { error: "not found" });
        const headers = { "Content-Type": preview.mime, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'", "Content-Disposition": "attachment" };
        if ("bytes" in preview) {
          res.writeHead(200, { ...headers, "Content-Length": preview.bytes.length });
          return void res.end(preview.bytes);
        }
        res.writeHead(200, { ...headers, "Content-Length": fs.statSync(preview.file).size });
        return void fs.createReadStream(preview.file).pipe(res);
      }
      // A transcript shown in the chat: read it, save corrected lines, or go back to what was heard.
      const transcript = /^\/api\/transcripts\/(tr-[a-z0-9]{6,32})$/.exec(url.pathname);
      if (transcript) {
        if (bearer(req)?.role !== "ui") return json(res, 401, { error: "unauthorized" });
        const ref = transcript[1]!;
        if (req.method === "POST") {
          const body = TranscriptEditSchema.safeParse(await readJson(req, 2 * 1024 * 1024).catch(() => null));
          if (!body.success) return json(res, 400, { error: "invalid request" });
          if (!transcripts.read(ref)) return json(res, 404, { error: "not found" });
          if (!("reset" in body.data ? transcripts.reset(ref) : transcripts.save(ref, body.data.lines))) return json(res, 409, { error: "The transcript changed. Open it again." });
          log.info("transcript.corrected", { lines: "reset" in body.data ? 0 : body.data.lines.length });
        } else if (req.method !== "GET") return json(res, 405, { error: "method not allowed" });
        const read = transcripts.read(ref);
        return read ? json(res, 200, read) : json(res, 404, { error: "not found" });
      }
      // A file Vibe Editor made, for its preview in the chat.
      const made = /^\/api\/exports\/file\/([^/]{1,1000})$/.exec(url.pathname);
      if (req.method === "GET" && made) {
        if (bearer(req)?.role !== "ui") return json(res, 401, { error: "unauthorized" });
        let name = "";
        try {
          name = decodeURIComponent(made[1]!);
        } catch {
          /* not a name */
        }
        const file = exported.file(name);
        const about = file && exported.about(name);
        if (!file || !about) return json(res, 404, { error: "not found" });
        res.writeHead(200, {
          // As with attachments: whatever is not a picture, a video or a sound is plain bytes, so it can never run as a page.
          "Content-Type": /^(image\/(png|jpeg|gif)|video\/|audio\/)/.test(about.mime) ? about.mime : "application/octet-stream",
          "Content-Length": about.size,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "sandbox; default-src 'none'",
          "Content-Disposition": "attachment",
        });
        return void fs.createReadStream(file).pipe(res);
      }
      if (req.method === "POST" && url.pathname === "/api/exports/show") {
        if (bearer(req)?.role !== "ui") return json(res, 401, { error: "unauthorized" });
        const body = (await readJson(req).catch(() => null)) as { name?: unknown } | null;
        const file = typeof body?.name === "string" ? exported.file(body.name) : null;
        if (!file) return json(res, 404, { error: "not found" });
        (overrides.showFile ?? showInFolder)(file);
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: "not found" });
    } catch (error) {
      log.error("http.error", { error: error as Error, path: req.url });
      if (!res.headersSent) json(res, 500, { error: "internal error" });
    }
  });

  // ---------- WebSocket ----------

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });

  server.on("upgrade", (req, socket, head) => {
    const origin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
    const pathname = (req.url ?? "").split("?")[0];
    if (pathname !== "/ws" || !isAllowedHost(req.headers.host, port) || !isAllowedOrigin(origin, port, config.allowedOrigins)) {
      log.warn("ws.upgrade_rejected", { origin, host: req.headers.host, path: pathname });
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });

  wss.on("connection", (socket: WebSocket) => {
    const client: Client = { id: crypto.randomUUID(), socket, role: null, name: "" };
    clients.add(client);

    // A connection that does not authenticate promptly is dropped.
    const authTimer = setTimeout(() => {
      if (client.role === null) socket.close(4401, "authentication timeout");
    }, config.authTimeoutMs);

    socket.on("message", (data) => {
      const message = parseClientMessage(data.toString());
      if (!message) {
        send(client, serverMessage("error", { code: "invalid_message", message: "Message did not match the protocol." }));
        if (client.role === null) socket.close(4400, "invalid message");
        return;
      }

      if (client.role === null) {
        if (message.type !== "auth") return socket.close(4401, "authenticate first");
        const identity = tokens.verify(message.payload.token);
        if (!identity) {
          send(client, serverMessage("auth.error", { reason: "Unknown or revoked token. Pair again." }));
          return socket.close(4403, "bad token");
        }
        if (identity.role === "executor" && executor) {
          send(client, serverMessage("auth.error", { reason: "Another Premiere executor is already connected." }));
          return socket.close(4409, "executor already connected");
        }
        clearTimeout(authTimer);
        client.role = identity.role;
        client.name = identity.name;
        log.info("ws.authenticated", { role: client.role, name: client.name, clientId: client.id });
        send(client, serverMessage("auth.ok", { role: client.role, clientId: client.id }));
        if (client.role === "ui") {
          send(client, serverMessage("state", state()));
          send(client, snapshotMessage());
          send(client, serverMessage("playhead", { seconds: context.playheadSeconds }));
          send(client, toolsMessage());
          send(client, serverMessage("plans", { plans: plans.pending() }));
          send(client, serverMessage("history", { records: history.recent(100) }));
          send(client, serverMessage("engine", chat.status()));
          send(client, serverMessage("chat", chat.state()));
        }
        broadcastState();
        return;
      }

      if (message.type === "ping") return send(client, serverMessage("pong", {}));
      if (message.type === "auth") {
        return send(client, serverMessage("error", { code: "already_authenticated", message: "Already authenticated." }));
      }

      // Every remaining message belongs to exactly one channel; the prefix names it.
      const channel: Role = message.type.startsWith("executor.") ? "executor" : "ui";
      if (client.role !== channel) {
        return send(client, serverMessage("error", { code: "forbidden", message: `Only the ${channel} channel may send ${message.type}.` }));
      }

      switch (message.type) {
        case "executor.hello":
          executor = { client, info: { ...message.payload, connectedAt: new Date().toISOString() } };
          log.info("executor.hello", { host: message.payload.host, simulated: message.payload.capabilities.simulated });
          chat.refreshStatus(); // which workflows can run depends on what this Premiere can do
          broadcastToUi(toolsMessage());
          return broadcastState();

        case "executor.snapshot": {
          const diff = context.accept(message.payload.snapshot);
          if (!diff) {
            return send(client, serverMessage("error", { code: "stale_snapshot", message: "Snapshot version did not increase; ignored." }));
          }
          log.debug("snapshot.accepted", {
            version: message.payload.snapshot.version,
            added: diff.added.length,
            removed: diff.removed.length,
            changed: diff.changed.length,
            selectionChanged: diff.selectionChanged,
          });
          trouble = null;
          broadcastSnapshot();
          return plans.onSnapshot(diff);
        }

        case "executor.dirty":
          if (!context.dirty) {
            context.markDirty();
            broadcastSnapshot();
          }
          return;

        case "executor.trouble":
          trouble = message.payload.message;
          log.warn("executor.trouble", { message: trouble });
          // What we hold may no longer be what is open.
          context.clear();
          return broadcastSnapshot();

        case "executor.playhead":
          context.playheadSeconds = message.payload.seconds;
          return broadcastToUi(serverMessage("playhead", { seconds: message.payload.seconds }));

        case "executor.result": {
          const pending = pendingCommands.get(message.payload.commandId);
          if (!pending) return;
          clearTimeout(pending.timer);
          pendingCommands.delete(message.payload.commandId);
          return pending.resolve({ ok: message.payload.ok, error: message.payload.error, data: message.payload.data });
        }

        case "ui.navigate": {
          const duration = context.snapshot?.sequence?.duration;
          if (duration === undefined) {
            return send(client, serverMessage("error", { code: "no_sequence", message: "No sequence is open." }));
          }
          return void sendCommand(client, { name: "playhead.set", seconds: Math.min(message.payload.seconds, duration) });
        }

        case "ui.select": {
          // A selection made against an old snapshot could name the wrong clips.
          if (!context.snapshot || message.payload.snapshotVersion !== context.snapshot.version || context.dirty) {
            return send(client, serverMessage("error", { code: "stale_snapshot", message: "The timeline changed. Try again." }));
          }
          const known = context.clipIds();
          if (!message.payload.clipIds.every((id) => known.has(id))) {
            return send(client, serverMessage("error", { code: "unknown_clip", message: "One of those clips no longer exists." }));
          }
          return void sendCommand(client, { name: "selection.set", clipIds: message.payload.clipIds });
        }

        // ---- approval pipeline. Proposing changes nothing; only an explicit decision runs anything. ----

        case "ui.plan.propose":
          return void attempt(client, () => {
            plans.propose({ title: message.payload.title, request: null, source: "manual", operations: message.payload.operations });
          });

        case "ui.plan.edit":
          return void attempt(client, () => plans.edit(message.payload.planId, message.payload.revision, message.payload.operationId, message.payload.operation));

        case "ui.plan.decide": {
          const { planId, revision, decision, operationIds, checkpoint } = message.payload;
          return void attempt(client, async () => {
            if (decision === "reject") {
              plans.reject(planId, revision);
              return "Plan rejected. Nothing was changed.";
            }
            const record = await plans.approve(planId, revision, operationIds, checkpoint);
            return record.status === "executed" && !record.note ? "Done. The changes were applied and verified." : `Finished with problems: ${record.note ?? "see Activity."}`;
          });
        }

        case "ui.history.undo":
          return void attempt(client, async () => {
            const record = await plans.undo(message.payload.recordId);
            return record.status === "executed" && !record.note ? "Undone." : `Undo finished with problems: ${record.note ?? "see Activity."}`;
          });

        case "ui.history.rollback":
          return void attempt(client, async () => (await plans.rollback(message.payload.recordId)).note ?? "Rolled back.");

        // ---- chat. A message starts a reply; what the reply may do is decided in engines/tools.ts and plans/manager.ts. ----

        case "ui.chat.send":
          return void attempt(client, () => {
            void chat.send(message.payload.text, message.payload.attachments);
          });
        case "ui.tool.press":
          return void attempt(client, () => {
            void chat.press(message.payload.tool, message.payload.language);
          });
        // The person's own answer to a question Claude put in the chat, and their own undo.
        case "ui.chat.confirm":
          return void attempt(client, () => chat.confirm(message.payload.planId, message.payload.revision, message.payload.approve));
        case "ui.chat.undo":
          return void attempt(client, () => chat.undo(message.payload.recordId));
        case "ui.autonomy.set":
          return chat.setAutonomy(message.payload.mode);
        case "ui.questions.set":
          return chat.setQuestions(message.payload.allowed);
        case "ui.chat.answer":
          return void attempt(client, () => {
            void chat.answer(message.payload.itemId, message.payload.answers);
          });
        case "ui.internal.set":
          chat.setInternal(message.payload.allowed);
          return void plans.refresh();
        case "ui.workflow.set":
          return void attempt(client, () => chat.setWorkflow(message.payload.id, message.payload.enabled));
        case "ui.chat.cancel":
          return chat.cancel();
        case "ui.chat.clear":
          return void attempt(client, () => chat.clear());
        case "ui.engine.set":
          return void attempt(client, () => chat.setEngine(message.payload.engine, message.payload.model));
        case "ui.engine.key.set":
          return void attempt(client, () => {
            chat.setKey(message.payload.key);
            return secrets.persistent ? "API key saved, encrypted for your Windows account." : "API key set for this session only.";
          });
        case "ui.engine.key.clear":
          return void attempt(client, () => {
            chat.clearKey();
            return "API key removed.";
          });

        case "ui.engine.signin":
          return void attempt(client, () => chat.signIn(message.payload.engine));

        // ---- this computer ----
        case "ui.computer.check":
          void chat.refreshEngines();
          return void sendComputer(client);
        case "ui.helper":
          return void attempt(client, async () => {
            const { id, action } = message.payload;
            await helpers?.[action](id);
          });
        case "ui.extras.check":
          sendExtras(client);
          return void extras?.check().then(() => sendExtras(client));
        case "ui.extra":
          return void attempt(client, async () => {
            const { id, action } = message.payload;
            await extras?.[action](id);
          });
      }
    });

    socket.on("close", () => {
      clearTimeout(authTimer);
      clients.delete(client);
      if (executor?.client === client) {
        executor = null;
        trouble = null;
        // Without an executor the snapshot describes nothing live; never show it as current.
        context.clear();
        chat.refreshStatus();
        broadcastSnapshot();
        plans.onExecutorGone();
        broadcastToUi(toolsMessage());
        // Commands still waiting on this executor will never be answered.
        for (const [commandId, pending] of pendingCommands) {
          clearTimeout(pending.timer);
          pendingCommands.delete(commandId);
          pending.resolve({ ok: false, code: "executor_gone", error: "Premiere disconnected." });
        }
        log.info("executor.disconnected", { clientId: client.id });
      }
      if (client.role !== null) broadcastState();
    });

    socket.on("error", (error) => log.warn("ws.error", { error, clientId: client.id }));
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, config.host, () => resolve());
  });
  const address = server.address();
  if (address && typeof address === "object") port = address.port;
  // Written only now: a second copy that could not start must not replace the key of the running one.
  for (const file of keyFiles) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, localKey.value, { mode: 0o600 });
    } catch (error) {
      log.warn("connect.key_not_written", { error: error as Error });
    }
  }
  void chat.refreshEngines();
  log.info("bridge.started", { port, version: BRIDGE_VERSION, dataDir: config.dataDir });

  return {
    port,
    key: localKey.value,
    tokens,
    state,
    plans,
    history,
    context,
    chat,
    premiereReadiness,
    speech,
    graphics,
    assets,
    stop: () =>
      new Promise<void>((resolve) => {
        chat.stop();
        helpers?.stop();
        extras?.stop();
        speech?.stop();
        graphics?.stop();
        for (const file of keyFiles) fs.rmSync(file, { force: true });
        for (const pending of pendingCommands.values()) clearTimeout(pending.timer);
        for (const client of clients) client.socket.terminate();
        wss.close();
        server.close(() => {
          history.close();
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}
