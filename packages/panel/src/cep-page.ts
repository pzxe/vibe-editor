// The page of the CEP panel, served by the Vibe Editor program and shown inside Premiere in a
// frame (see cep/relay.ts). Everything it needs from Premiere goes through the frame's parent.
import type { AskPremiere } from "./cep-adapter.ts";
import { CepPremiereAdapter } from "./cep-adapter.ts";
import { startPanel } from "./shell.ts";

const TOKENS_KEY = "vibe.panel.tokens";
/** Importing a large file or copying a long sequence takes a while; the program gives up later than this. */
const ANSWER_MS = 110_000;
/** Premiere answers nothing else while it exports. */
const EXPORT_MS = 6 * 3600_000;

/** A page opened from disk says "null"; some versions of the browser inside Premiere say "file://". */
const fromPanel = (event: MessageEvent) => event.source === window.parent && (event.origin === "null" || event.origin === "file://");

const waiting = new Map<number, (text: string) => void>();
let count = 0;

const ask: AskPremiere = (name, ...args) =>
  new Promise((resolve, reject) => {
    const id = ++count;
    const timer = setTimeout(() => {
      waiting.delete(id);
      reject(new Error("Premiere did not answer."));
    }, name === "exportSequence" ? EXPORT_MS : ANSWER_MS);
    waiting.set(id, (text) => {
      clearTimeout(timer);
      let answer: { ok?: unknown; value?: unknown; error?: unknown };
      try {
        answer = JSON.parse(text) as typeof answer;
      } catch {
        return reject(new Error("Premiere could not run the panel's script."));
      }
      if (answer.ok === true) resolve(answer.value);
      else reject(new Error(String(answer.error ?? "Premiere reported an error.")));
    });
    // The parent has no address that could be named here. What is sent holds no secret.
    window.parent.postMessage({ vibe: "ask", id, name, args }, "*");
  });

/** The key this program left for the panel, which reads it from a file (see LocalKey in the bridge). */
let gotKey: ((key: string | null) => void) | null = null;
const readKey = () =>
  new Promise<string | null>((resolve) => {
    gotKey = resolve;
    setTimeout(() => resolve(null), 3000);
    window.parent.postMessage({ vibe: "key" }, "*");
  });

window.addEventListener("message", (event) => {
  if (!fromPanel(event)) return;
  const message = event.data as { vibe?: unknown; id?: unknown; text?: unknown; version?: unknown; key?: unknown } | null;
  if (message?.vibe === "key") return gotKey?.(typeof message.key === "string" ? message.key : null);
  if (message?.vibe === "answer" && typeof message.id === "number") {
    const done = waiting.get(message.id);
    waiting.delete(message.id);
    done?.(String(message.text));
  } else if (message?.vibe === "host" && !started) {
    started = true;
    const version = String(message.version).slice(0, 64) || "0.0.0";
    startPanel({
      address: location.host,
      greeting: `panel loaded · Premiere ${version} · CEP`,
      adapter: async () => {
        const adapter = new CepPremiereAdapter(ask, version);
        await adapter.prepare();
        return adapter;
      },
      playheadPollMs: 250, // each look is a script Premiere runs
      store: {
        load: async () => localStorage.getItem(TOKENS_KEY),
        save: async (text) => (text ? localStorage.setItem(TOKENS_KEY, text) : localStorage.removeItem(TOKENS_KEY)),
      },
      readKey,
      page(url) {
        const page = document.createElement("iframe");
        page.src = url;
        page.allow = "clipboard-write";
        page.style.cssText = "width:100%;height:100%;border:0;display:block";
        return page;
      },
    });
  }
});

let started = false;
// Opened in an ordinary browser tab there is no Premiere to talk to.
if (window.parent === window) document.getElementById("status")!.textContent = "This page belongs inside Premiere Pro.";
else window.parent.postMessage({ vibe: "hello" }, "*");
