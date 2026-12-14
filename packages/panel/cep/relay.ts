// The page Premiere opens for the CEP panel. It does three small things:
//   0. starts the Vibe Editor program when it is not running
//   1. shows the page the Vibe Editor program serves on this computer (packages/ui/premiere.html)
//   2. passes that page's requests on to host.jsx, and the answers back
//
// The page is in a frame so that it belongs to the program's own address, where the program
// accepts connections. This file, opened from disk, has the address "null", like any sandboxed
// page on the web, and is never trusted with a connection.
//
// Only the frame, only from the program's address, and only names host.jsx knows: text from
// the page is never run as code. Arguments arrive there as plain data.

interface AdobeCep {
  evalScript(script: string, callback: (answer: string) => void): void;
  getHostEnvironment(): string;
  getSystemPath(name: string): string;
}
/** Built into the browser inside Adobe's programs, documented in the CEP cookbook. */
interface CepTools {
  fs: { readFile(path: string): { data: string; err: number } };
  process: { createProcess(program: string, ...args: string[]): { data: number; err: number } };
}
/** put in by build-cep.mjs */
declare const __PANEL_PORT__: number;

const cep = (window as unknown as { __adobe_cep__: AdobeCep }).__adobe_cep__;
const tools = (window as unknown as { cep?: CepTools }).cep;
const ORIGIN = `http://127.0.0.1:${__PANEL_PORT__}`;
const frame = document.getElementById("page") as HTMLIFrameElement;
const wait = document.getElementById("wait") as HTMLElement;

/** One of the two small files Vibe Editor keeps for this panel in the account's application data. */
function ours(name: "program.json" | "panel-key.txt"): string | null {
  try {
    const folder = decodeURI(cep.getSystemPath("userData")).replace(/^file:\/\/\/?/, "");
    const read = tools!.fs.readFile(`${folder}/VibeEditor/${name}`);
    return read.err === 0 ? read.data : null;
  } catch {
    return null;
  }
}

let started = 0;
let startedAt = 0;
/** Starts the program, without a window. It ends by itself when Premiere is closed. */
function startProgram(): void {
  if (started >= 5 || Date.now() - startedAt < 20_000) return;
  let program: unknown;
  try {
    program = (JSON.parse(ours("program.json") ?? "{}") as { program?: unknown }).program;
  } catch {
    program = null;
  }
  // Only ever our own program, under its own name.
  if (typeof program !== "string" || !/^[A-Za-z]:\\[^"]*\\Vibe Editor\.exe$/.test(program)) return explain("Vibe Editor is not installed", "Run the Vibe Editor setup program again and leave the Premiere panel ticked.");
  started++;
  startedAt = Date.now();
  const result = tools!.process.createProcess(program, "--with-premiere");
  if (result.err !== 0) explain("Start Vibe Editor", "Premiere could not start it. Close Premiere, open it again and reopen this panel.");
  else if (started >= 5) explain("Vibe Editor does not start", "Restart Premiere. If that does not help, open Vibe Editor from the Start menu to see what is missing.");
}

function explain(title: string, text: string): void {
  wait.querySelector("h1")!.textContent = title;
  wait.querySelector("p")!.textContent = text;
}

/** Data as a literal the 1999 script engine can read: JSON, without the two line ends it trips over. */
const literal = (value: unknown) => JSON.stringify(value ?? null).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

window.addEventListener("message", (event) => {
  if (event.source !== frame.contentWindow || event.origin !== ORIGIN) return;
  const message = event.data as { vibe?: unknown; id?: unknown; name?: unknown; args?: unknown } | null;
  if (!message) return;
  const answer = (body: object) => frame.contentWindow?.postMessage(body, ORIGIN);
  if (message.vibe === "hello") {
    let version = "0.0.0";
    try {
      version = String((JSON.parse(cep.getHostEnvironment()) as { appVersion?: unknown }).appVersion ?? version);
    } catch {
      /* the version stays unknown */
    }
    answer({ vibe: "host", version });
  } else if (message.vibe === "key") {
    answer({ vibe: "key", key: ours("panel-key.txt")?.trim() ?? null });
  } else if (message.vibe === "ask" && typeof message.id === "number" && typeof message.name === "string" && /^[a-zA-Z_]{1,40}$/.test(message.name) && Array.isArray(message.args)) {
    const id = message.id;
    // "EvalScript error." is what CEP says when the script could not run at all.
    cep.evalScript(`VIBE.call(${literal(message.name)}, ${literal(message.args)})`, (text) => answer({ vibe: "answer", id, text }));
  }
});

async function isRunning(): Promise<boolean> {
  try {
    // "no-cors": whether anything answers is all this page may learn, and all it needs.
    await fetch(`${ORIGIN}/health`, { mode: "no-cors", cache: "no-store" });
    return true;
  } catch {
    return false;
  }
}

async function watch(): Promise<void> {
  let shown = false;
  for (;;) {
    if (await isRunning()) {
      started = 0;
      if (!shown) {
        shown = true;
        frame.src = `${ORIGIN}/ui/premiere.html`;
        frame.style.display = "block";
        wait.style.display = "none";
      }
    } else startProgram(); // also when it stopped in the middle; the page in the frame connects again by itself
    await new Promise((resolve) => setTimeout(resolve, shown ? 5000 : 1000));
  }
}
void watch();
