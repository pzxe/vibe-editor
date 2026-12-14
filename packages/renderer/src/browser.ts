// A headless Chromium-family browser (Chrome or Edge, whichever is installed), driven over the
// DevTools protocol. It is used for one thing: drawing a graphic's frames.
//
// The page it draws may have been written by the model, so the browser is started in a throwaway
// profile with its sandbox on and no way to reach the network or the disk:
//   - every request goes to a proxy address where nothing listens, and DNS resolves nothing;
//   - the page is given as text (never a file or a URL), under a content-security policy that
//     allows inline script and style and data: pictures and fonts, and nothing else;
//   - downloads are refused, and the browser is killed when the render ends or stalls.
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WebSocket } from "ws";

/** A problem worth telling the person about, in plain words. */
export class RenderError extends Error {}

/**
 * Where Chrome or Edge is installed. VIBE_BROWSER_PATH wins; otherwise the standard install
 * folders are tried, taken from the environment rather than written down as fixed paths.
 */
/** The environment for a helper program: everything except credentials, which no helper needs. */
export function childEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !/^(ANTHROPIC_|CLAUDE_CODE_OAUTH)|(API_?KEY|TOKEN|SECRET|PASSWORD)$/i.test(name)));
}

export function findBrowser(env: NodeJS.ProcessEnv = process.env): string | null {
  const isFile = (file: string | undefined): file is string => {
    try {
      return !!file && fs.statSync(file).isFile();
    } catch {
      return false;
    }
  };
  const chosen = env.VIBE_BROWSER_PATH?.trim();
  if (chosen) return isFile(chosen) ? chosen : null;
  const candidates: string[] = [];
  if (process.platform === "win32") {
    for (const root of [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA]) {
      if (!root) continue;
      candidates.push(path.join(root, "Google", "Chrome", "Application", "chrome.exe"), path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"));
    }
  } else if (process.platform === "darwin") {
    candidates.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge");
  } else {
    for (const dir of (env.PATH ?? "").split(path.delimiter)) for (const name of ["google-chrome", "chromium", "chromium-browser", "microsoft-edge"]) if (dir) candidates.push(path.join(dir, name));
  }
  return candidates.find(isFile) ?? null;
}

const CONTENT_POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data:";

/** The page's HTML with the policy and the canvas description put in front of it. */
export function wrapDocument(html: string, vibe: unknown): string {
  // "<" is escaped so no value can close the script element it sits in.
  const data = JSON.stringify(vibe).replace(/</g, "\\u003c");
  const body = html.replace(/^\uFEFF?\s*<!doctype[^>]*>/i, "");
  return `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CONTENT_POLICY}"><style>html,body{margin:0;padding:0;overflow:hidden;background:transparent}</style><script>window.VIBE=${data};</script>${body}`;
}

export interface Page {
  /** Moves the page to a time, and returns what the page says identifies this frame's picture (or null). */
  seek(seconds: number, frame: number): Promise<string | null>;
  /** The page as a PNG with transparency. */
  capture(): Promise<Buffer>;
  /** The page as a PDF, A4. */
  pdf(): Promise<Buffer>;
  close(): void;
}

const COMMAND_TIMEOUT_MS = 15_000;

/** Opens `html` in a fresh, isolated browser at the given size. The caller must close() it. */
export async function openPage(browserPath: string, html: string, vibe: { width: number; height: number } & Record<string, unknown>): Promise<Page> {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-render-"));
  let child: ChildProcess | null = null;
  let socket: WebSocket | null = null;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      socket?.terminate();
    } catch {
      /* already gone */
    }
    child?.kill();
    // The browser holds files in its profile for a moment after it dies.
    const remove = (triesLeft: number) => fs.rm(profile, { recursive: true, force: true }, (error) => void (error && triesLeft > 0 && setTimeout(() => remove(triesLeft - 1), 500).unref()));
    setTimeout(() => remove(6), 200).unref();
  };

  try {
    child = spawn(
      browserPath,
      [
        "--headless=new",
        "--remote-debugging-port=0",
        `--user-data-dir=${profile}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-sync",
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-default-apps",
        "--mute-audio",
        "--hide-scrollbars",
        "--force-color-profile=srgb",
        "--force-device-scale-factor=1",
        // No network: nothing listens on the proxy, loopback goes through it too, and names do not resolve.
        "--proxy-server=http://127.0.0.1:9",
        "--proxy-bypass-list=<-loopback>",
        "--host-resolver-rules=MAP * ~NOTFOUND",
        // WebRTC could otherwise send packets straight to an address, past the dead proxy.
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--webrtc-ip-handling-policy=disable_non_proxied_udp",
        `--window-size=${vibe.width},${vibe.height}`,
        "about:blank",
      ],
      { stdio: ["ignore", "ignore", "pipe"], windowsHide: true },
    );
    const endpoint = await new Promise<string>((resolve, reject) => {
      let text = "";
      const timer = setTimeout(() => reject(new RenderError("The browser did not start in time.")), 20_000);
      child!.stderr!.on("data", (chunk: Buffer) => {
        text = (text + chunk.toString("utf8")).slice(-8000);
        const found = /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/\S+)/.exec(text);
        if (found) {
          clearTimeout(timer);
          resolve(found[1]!);
        }
      });
      child!.once("error", (error) => (clearTimeout(timer), reject(new RenderError(`The browser could not be started: ${error.message}`))));
      child!.once("exit", () => (clearTimeout(timer), reject(new RenderError("The browser closed before it was ready."))));
    });

    socket = new WebSocket(endpoint, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
    await new Promise<void>((resolve, reject) => {
      socket!.once("open", () => resolve());
      socket!.once("error", () => reject(new RenderError("The browser could not be reached.")));
    });
    let nextId = 1;
    const waiting = new Map<number, { resolve(value: any): void; reject(error: Error): void; timer: NodeJS.Timeout }>();
    socket.on("message", (raw) => {
      const message = JSON.parse(String(raw)) as { id?: number; result?: unknown; error?: { message: string } };
      const pending = message.id === undefined ? undefined : waiting.get(message.id);
      if (!pending) return;
      waiting.delete(message.id!);
      clearTimeout(pending.timer);
      if (message.error) pending.reject(new RenderError(`The browser refused a step: ${message.error.message}`));
      else pending.resolve(message.result);
    });
    socket.on("close", () => {
      for (const pending of waiting.values()) pending.reject(new RenderError("The browser closed while drawing."));
      waiting.clear();
    });
    let sessionId: string | undefined;
    const send = <T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const id = nextId++;
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new RenderError("The graphic stopped responding while it was being drawn."));
        }, COMMAND_TIMEOUT_MS);
        waiting.set(id, { resolve, reject, timer });
        socket!.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      });

    const { targetId } = await send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
    sessionId = (await send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true })).sessionId;
    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: vibe.width, height: vibe.height, deviceScaleFactor: 1, mobile: false });
    await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    await send("Network.enable");
    await send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await send("Page.setDownloadBehavior", { behavior: "deny" }).catch(() => {});
    const { frameTree } = await send<{ frameTree: { frame: { id: string } } }>("Page.getFrameTree");
    await send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: wrapDocument(html, vibe) });

    const evaluate = async (expression: string): Promise<unknown> => {
      const out = await send<{ result: { value?: unknown }; exceptionDetails?: { text: string; exception?: { description?: string } } }>("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (out.exceptionDetails) throw new RenderError(`The graphic's script failed: ${(out.exceptionDetails.exception?.description ?? out.exceptionDetails.text).slice(0, 400)}`);
      return out.result.value;
    };
    await evaluate("document.fonts.ready.then(() => true)");

    return {
      close,
      seek: async (seconds, frame) => {
        // CSS and Web Animations are frozen and set to the frame's time, so they render the same every run.
        const key = await evaluate(
          `(async (t, f) => { for (const a of document.getAnimations()) { try { a.pause(); a.currentTime = t * 1000; } catch (e) {} } const k = typeof window.vibeFrame === "function" ? await window.vibeFrame(t, f) : null; return typeof k === "string" ? k : null; })(${seconds}, ${frame})`,
        );
        return typeof key === "string" ? key : null;
      },
      capture: async () => Buffer.from((await send<{ data: string }>("Page.captureScreenshot", { format: "png", optimizeForSpeed: true })).data, "base64"),
      pdf: async () => Buffer.from((await send<{ data: string }>("Page.printToPDF", { printBackground: true, preferCSSPageSize: true, paperWidth: 8.27, paperHeight: 11.69 })).data, "base64"),
    };
  } catch (error) {
    close();
    throw error;
  }
}

/** Draws a page once, as a picture or a PDF. The same isolated browser as for graphics: no network, no disk. */
export async function drawPage(browserPath: string, html: string, kind: "png" | "pdf", size: { width: number; height: number }): Promise<Buffer> {
  const page = await openPage(browserPath, kind === "pdf" ? `<style>html,body{overflow:visible!important}</style>${html}` : html, size);
  try {
    return kind === "pdf" ? await page.pdf() : await page.capture();
  } finally {
    page.close();
  }
}
