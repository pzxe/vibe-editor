// The Vibe Editor panel inside Premiere Pro.
//
// It does two jobs and nothing else:
//   1. Executor: connects out to the Vibe Editor program on this computer (127.0.0.1 only),
//      describes the open sequence, and carries out approved plans through adapter.ts.
//   2. Shows the chat, which is the same interface the program serves to a browser.
//
// The manifest grants it the local Vibe Editor address, and files: it reads one, the key the program
// leaves in its data folder, so that nobody has to type a code. It cannot start programs. No key or account detail is ever stored here; the
// only secrets it holds are the two tokens for the program on this computer.
//
// STATUS: never run inside Premiere. See docs/REAL_PREMIERE_CHECKLIST.md.
import { DEFAULT_PORT } from "@vibe/protocol";
import type { premierepro } from "@adobe/premierepro";
import { UxpPremiereAdapter } from "./adapter.ts";
import { startPanel } from "./shell.ts";

declare const require: (id: string) => any;

const ppro = require("premierepro") as premierepro;
const uxp = require("uxp");

const TOKENS_KEY = "vibe.panel.tokens";

startPanel({
  address: `127.0.0.1:${DEFAULT_PORT}`,
  greeting: `panel loaded · Premiere ${uxp.host?.version ?? "?"} · UXP ${uxp.versions?.uxp ?? "?"}`,
  async adapter() {
    const adapter = new UxpPremiereAdapter(ppro, { premiere: String(uxp.host?.version ?? "0.0.0"), uxp: uxp.versions?.uxp ? String(uxp.versions.uxp) : undefined });
    await adapter.prepare();
    return adapter;
  },
  // Premiere's protected store when there is one, the panel's own storage otherwise.
  store: {
    async load() {
      try {
        const stored = await uxp.storage.secureStorage.getItem(TOKENS_KEY);
        if (stored) return typeof stored === "string" ? stored : new TextDecoder().decode(stored);
      } catch {
        /* no protected store */
      }
      return localStorage.getItem(TOKENS_KEY);
    },
    async save(text) {
      try {
        if (text) await uxp.storage.secureStorage.setItem(TOKENS_KEY, text);
        else await uxp.storage.secureStorage.removeItem(TOKENS_KEY);
        localStorage.removeItem(TOKENS_KEY);
      } catch {
        if (text) localStorage.setItem(TOKENS_KEY, text);
        else localStorage.removeItem(TOKENS_KEY);
      }
    },
  },
  async readKey() {
    // Never tried in Premiere, like the rest of this panel.
    const home = String(require("os").homedir()).replace(/\\/g, "/");
    return String(await require("fs").readFile(`file:/${home}/AppData/Local/VibeEditor/connect-key.txt`, { encoding: "utf-8" }));
  },
  page(url) {
    const page = document.createElement("webview");
    page.setAttribute("src", url);
    page.setAttribute("width", "100%");
    page.setAttribute("height", "100%");
    return page;
  },
});
