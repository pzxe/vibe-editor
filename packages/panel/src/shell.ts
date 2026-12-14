// What the person sees in the panel around the chat: is Vibe Editor running, and then
// the chat. The same for both panels; what differs is in PanelHost.
import { ExecutorSession } from "@vibe/executor-core";
import type { PremiereAdapter } from "@vibe/executor-core";
import { ConnectResponseSchema } from "@vibe/protocol";
import { BridgeClient } from "@vibe/protocol/client";

export interface PanelHost {
  /** where the Vibe Editor program answers, e.g. "127.0.0.1:47600" */
  address: string;
  /** first line of the details */
  greeting: string;
  adapter(): Promise<PremiereAdapter>;
  /** how often the playhead is read */
  playheadPollMs?: number;
  /** keeps the two tokens; null forgets them */
  store: { load(): Promise<string | null>; save(text: string | null): Promise<void> };
  /** the key the program left in a file for this Windows account; null: there is none */
  readKey(): Promise<string | null>;
  /** an element that shows the chat page */
  page(url: string): HTMLElement;
}

let host: PanelHost;


interface Tokens {
  executor: string;
  ui: string;
}

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const dot = $("dot");
const statusLine = $("status");
const message = $("message");
const view = $("view");
const logBox = $("log");

function log(text: string): void {
  const lines = `${logBox.textContent ?? ""}${new Date().toISOString().slice(11, 19)} ${text}\n`.split("\n");
  logBox.textContent = lines.slice(-80).join("\n");
  logBox.scrollTop = logBox.scrollHeight;
}

function setStatus(kind: "idle" | "online" | "problem", text: string): void {
  dot.className = kind === "idle" ? "" : kind;
  statusLine.textContent = text;
}

function show(title: string, body: string): void {
  view.style.display = "none";
  message.style.display = "block";
  message.innerHTML = "";
  const heading = document.createElement("h1");
  heading.textContent = title;
  const paragraph = document.createElement("p");
  paragraph.textContent = body;
  message.append(heading, paragraph);
}

$("details").addEventListener("click", () => {
  logBox.style.display = logBox.style.display === "block" ? "none" : "block";
});

async function loadTokens(): Promise<Tokens | null> {
  try {
    const raw = await host.store.load();
    const parsed = raw ? (JSON.parse(raw) as Partial<Tokens>) : null;
    return parsed && typeof parsed.executor === "string" && typeof parsed.ui === "string" ? { executor: parsed.executor, ui: parsed.ui } : null;
  } catch {
    return null;
  }
}

async function saveTokens(tokens: Tokens | null): Promise<void> {
  await host.store.save(tokens ? JSON.stringify(tokens) : null).catch(() => undefined); // not stored: the connection lasts until the panel is closed
}

// ---- the program on this computer ----

async function programIsRunning(): Promise<boolean> {
  try {
    return (await fetch(`http://${host.address}/health`)).ok;
  } catch {
    return false;
  }
}

/** Shows the program its key and gets the tokens for both halves of the panel. null: no key yet, or an old one. */
async function connectByKey(): Promise<Tokens | null> {
  const key = await host.readKey().catch(() => null);
  if (!key) return null;
  const response = await fetch(`http://${host.address}/connect`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key: key.trim(), role: "executor", name: "Premiere panel", withUi: true }),
  });
  const parsed = ConnectResponseSchema.safeParse(await response.json());
  return response.ok && parsed.success && parsed.data.uiToken ? { executor: parsed.data.token, ui: parsed.data.uiToken } : null;
}

let client: BridgeClient | null = null;
let session: ExecutorSession | null = null;

function disconnect(): void {
  client?.stop();
  session?.stop();
  client = null;
  session = null;
}

function showChat(uiToken: string): void {
  message.style.display = "none";
  view.style.display = "block";
  if (view.firstChild) return;
  // The token travels after the #, which is never sent over the network.
  const page = host.page(`http://${host.address}/ui/#token=${uiToken}`);
  page.addEventListener("loaderror", () => log("the chat page could not be loaded"));
  view.appendChild(page);
}

async function connect(tokens: Tokens): Promise<void> {
  disconnect();
  const adapter = await host.adapter();
  const version = adapter.host().version;

  const executor = new ExecutorSession({
    adapter,
    playheadPollMs: host.playheadPollMs,
    send: (outgoing) => client?.send(outgoing) ?? false,
    onError: (where, error) => log(`${where}: ${error instanceof Error ? error.message : String(error)}`),
  });
  session = executor;
  client = new BridgeClient({
    url: `ws://${host.address}/ws`,
    token: tokens.executor,
    onMessage: (incoming) => void executor.onMessage(incoming),
    onAuthenticated: () => executor.onConnected(),
    onStatus: (status, detail) => {
      log(`connection: ${status}${detail ? ` (${detail})` : ""}`);
      if (status === "online") {
        setStatus("online", `Connected · Premiere Pro ${version}`);
        showChat(tokens.ui);
      } else if (status === "rejected") {
        // The program no longer knows this panel (its data was reset, or another Premiere is connected).
        disconnect();
        view.innerHTML = "";
        if (detail && /already connected/i.test(detail)) {
          setStatus("problem", "Another Premiere is connected");
          show("Vibe Editor is in use", "Another Premiere window is already connected to Vibe Editor. Close this panel there, then reopen it here.");
        } else {
          void saveTokens(null).then(start);
        }
      } else if (status === "offline") {
        setStatus("problem", "Vibe Editor is not running");
      } else {
        setStatus("idle", "Connecting…");
      }
    },
  });
  client.start();
}

async function start(): Promise<void> {
  setStatus("idle", "Looking for Vibe Editor…");
  show("Vibe Editor", "Looking for the Vibe Editor program on this computer…");
  let announced = false;
  while (!(await programIsRunning())) {
    if (!announced) {
      announced = true;
      setStatus("problem", "Vibe Editor is not running");
      show("Starting Vibe Editor", "This panel connects by itself as soon as it is running.");
      log("the Vibe Editor program is not answering on this computer");
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  let tokens = await loadTokens();
  for (let tries = 1; !tokens; tries++) {
    tokens = await connectByKey().catch(() => null);
    if (tokens) break;
    if (tries === 3) {
      setStatus("problem", "Not connected");
      show("Vibe Editor is already open", "Another Vibe Editor is running that this panel cannot use. Close it. This panel then starts its own and connects by itself.");
      log("no key that the running program accepts");
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  await saveTokens(tokens);
  return connect(tokens);
}

/** Starts the panel. Called once, by the page that hosts it. */
export function startPanel(where: PanelHost): void {
  host = where;
  log(where.greeting);
  void start();
}
