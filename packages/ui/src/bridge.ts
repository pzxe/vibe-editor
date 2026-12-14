// Connection to the Vibe Bridge from the interface: connecting, token storage, live state, uploads.
import { useEffect, useMemo, useRef, useState } from "react";
import { AttachmentSchema, ConnectResponseSchema, clientMessage } from "@vibe/protocol";
import type { Attachment, BridgeState, ChatState, ClientMessage, ComputerCheck, EngineId, EngineStatus, ExtraAction, ExtraInfo, HelperId, HelperInfo, PremiereStep, ToolInfo } from "@vibe/protocol";
import { BridgeClient } from "@vibe/protocol/client";
import type { ClientStatus } from "@vibe/protocol/client";

const TOKEN_KEY = "vibe.ui.token";

/**
 * Inside Premiere the panel connects and hands the interface its token in the address, after
 * the #. That part of an address is never sent to a server and is removed from view at once.
 */
function tokenFromAddress(): string | null {
  try {
    const match = /^#token=([A-Za-z0-9_-]{16,256})$/.exec(location.hash);
    if (!match) return null;
    history.replaceState(null, "", location.pathname + location.search);
    return match[1] ?? null;
  } catch {
    return null;
  }
}

export function loadToken(): string | null {
  const handed = tokenFromAddress();
  if (handed) {
    saveToken(handed);
    return handed;
  }
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function saveToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable: the connection lasts for this page only */
  }
}

/** The key in the address the program opens in the browser. Removed from view at once, like the token. */
export function keyFromAddress(): string | null {
  const key = /^#key=([A-Za-z0-9_-]{20,200})$/.exec(location.hash)?.[1] ?? null;
  if (key) history.replaceState(null, "", location.pathname + location.search);
  return key;
}

/** Exchanges that key for a token. null: it did not work, for example because the program has been restarted since. */
export async function connectWithKey(key: string): Promise<string | null> {
  try {
    const res = await fetch("/connect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, role: "ui", name: "Vibe Editor interface" }),
    });
    const parsed = ConnectResponseSchema.safeParse(await res.json());
    return res.ok && parsed.success ? parsed.data.token : null;
  } catch {
    return null;
  }
}

/** Sends one file to the bridge. `onProgress` gets a fraction between 0 and 1. */
export function uploadAttachment(token: string, file: File, onProgress: (fraction: number) => void): { done: Promise<Attachment>; cancel: () => void } {
  const request = new XMLHttpRequest();
  const done = new Promise<Attachment>((resolve, reject) => {
    request.open("POST", "/api/attachments");
    request.setRequestHeader("Authorization", `Bearer ${token}`);
    request.setRequestHeader("X-Vibe-Filename", encodeURIComponent(file.name));
    request.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    request.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
    request.onerror = () => reject(new Error("The upload did not reach the bridge."));
    request.onabort = () => reject(new Error("Cancelled."));
    request.onload = () => {
      try {
        const body = JSON.parse(request.responseText) as { attachment?: unknown; error?: string };
        if (request.status !== 200) return reject(new Error(body.error ?? `The bridge refused the file (${request.status}).`));
        resolve(AttachmentSchema.parse(body.attachment));
      } catch {
        reject(new Error("The bridge sent an unexpected reply."));
      }
    };
    request.send(file);
  });
  return { done, cancel: () => request.abort() };
}

const assetPreviews = new Map<string, Promise<string | null>>();

/** A local address for an asset's small picture or its sound. The bridge fetches it; the interface never talks to the web. */
export function assetPreview(token: string, ref: string): Promise<string | null> {
  let preview = assetPreviews.get(ref);
  if (!preview) {
    preview = fetch(`/api/assets/${ref}/preview`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => (blob ? URL.createObjectURL(blob) : null))
      .catch(() => null);
    assetPreviews.set(ref, preview);
    // a failure is tried again the next time it is asked for
    void preview.then((url) => url === null && assetPreviews.delete(ref));
  }
  return preview;
}

const graphicPreviews = new Map<string, Promise<string | null>>();

/** A local address for playing a graphic's preview. Fetched with the token, like attachments. */
export function graphicPreview(token: string, id: string): Promise<string | null> {
  let preview = graphicPreviews.get(id);
  if (!preview) {
    preview = fetch(`/api/graphics/${id}/preview`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => (blob ? URL.createObjectURL(blob) : null))
      .catch(() => null);
    graphicPreviews.set(id, preview);
  }
  return preview;
}

export interface TranscriptText {
  label: string;
  timesAre: string;
  language: string;
  corrected: boolean;
  lines: Array<{ at: number; until: number; from: number; to: number; text: string }>;
}

/** Reads an opened transcript, or saves corrected lines (or takes every correction back) and reads it again. Null: it is no longer open. */
export async function transcriptText(token: string, ref: string, change?: { lines: Array<{ from: number; to: number; text: string }> } | { reset: true }): Promise<TranscriptText | null> {
  const res = await fetch(`/api/transcripts/${ref}`, {
    method: change ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, ...(change ? { "Content-Type": "application/json" } : {}) },
    ...(change ? { body: JSON.stringify(change) } : {}),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("not saved");
  return (await res.json()) as TranscriptText;
}

/** Asks the bridge to show a file it wrote in its folder. False when the file is gone. */
export const showExport = (token: string, name: string): Promise<boolean> =>
  fetch("/api/exports/show", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ name }) }).then(
    (res) => res.ok,
    () => false,
  );

/** A local address for a file the bridge made, or null when it is gone. The caller gives the address back when done. */
export const exportPreview = (token: string, name: string): Promise<string | null> =>
  fetch(`/api/exports/file/${encodeURIComponent(name)}`, { headers: { Authorization: `Bearer ${token}` } })
    .then((res) => (res.ok ? res.blob() : null))
    .then((blob) => (blob ? URL.createObjectURL(blob) : null))
    .catch(() => null);

const previews = new Map<string, Promise<string | null>>();

/** A local address for showing an attached picture. The file is fetched with the token, never by a plain link. */
export function attachmentPreview(token: string, id: string): Promise<string | null> {
  let preview = previews.get(id);
  if (!preview) {
    preview = fetch(`/api/attachments/${id}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => (blob ? URL.createObjectURL(blob) : null))
      .catch(() => null);
    previews.set(id, preview);
  }
  return preview;
}

export interface Computer {
  checks: ComputerCheck[];
  /** from "Premiere is on this computer" to "its timeline can be edited" */
  premiere: PremiereStep[];
  helpers: HelperInfo[];
}

export interface BridgeConnection {
  status: ClientStatus;
  state: BridgeState | null;
  /** most recent problem reported by the bridge, cleared after a few seconds */
  notice: string | null;
  /** most recent success message, cleared after a few seconds */
  info: string | null;
  /** the conversation, whether a reply is being written, and what Claude is busy with */
  chat: ChatState;
  /** which engine is active, what each needs, and whether an API key is set. null until the bridge says. */
  engine: EngineStatus | null;
  /** everything Vibe Editor can do, and whether each can be used right now */
  tools: ToolInfo[];
  /** what was found on this computer and what can be downloaded; null until asked for */
  computer: Computer | null;
  checkComputer: () => void;
  /** plugins and packs for Premiere; empty until asked for */
  extras: ExtraInfo[];
  checkExtras: () => void;
  extra: (id: string, action: ExtraAction) => void;
  /** Opens the engine's own sign-in window on this computer. */
  signIn: (engine: EngineId) => void;
  helper: (id: HelperId, action: "install" | "cancel" | "remove") => void;
  sendChat: (text: string, attachments: string[]) => void;
  /** Does a tool's job at once. `language` is the one the interface is in. */
  press: (tool: string, language: string) => void;
  cancelChat: () => void;
  clearChat: () => void;
  /** the person's answer to a question Claude put in the chat */
  confirm: (planId: string, revision: number, approve: boolean) => void;
  undo: (recordId: string) => void;
  setEngine: (engine: EngineId, model?: string) => void;
  setAutonomy: (mode: "auto" | "ask") => void;
  setWorkflow: (id: string, enabled: boolean) => void;
  /** Whether Claude may ask questions with ready answers before it edits. */
  setQuestions: (allowed: boolean) => void;
  /** Whether the interface inside Premiere that Adobe does not document may be used. */
  setInternal: (allowed: boolean) => void;
  /** The person's answers to Claude's questions, one per question. */
  answer: (itemId: string, answers: Array<{ chosen: number[]; text: string }>) => void;
  /** Hands the key to the bridge. This interface keeps no copy. */
  setApiKey: (key: string) => void;
  clearApiKey: () => void;
}

const EMPTY_CHAT: ChatState = { items: [], busy: false, activity: null, press: null };

export function useBridge(token: string | null): BridgeConnection {
  const [status, setStatus] = useState<ClientStatus>("offline");
  const [state, setState] = useState<BridgeState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [chat, setChat] = useState<ChatState>(EMPTY_CHAT);
  const [engine, setEngineStatus] = useState<EngineStatus | null>(null);
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [computer, setComputer] = useState<Computer | null>(null);
  const [extras, setExtras] = useState<ExtraInfo[]>([]);
  const clientRef = useRef<BridgeClient | null>(null);

  useEffect(() => {
    if (!token) return;
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const client = new BridgeClient({
      url: `${scheme}://${location.host}/ws`,
      token,
      onStatus: (next) => {
        setStatus(next);
        if (next !== "online") {
          // everything from a previous connection is unverified once we are offline
          setState(null);
          setEngineStatus(null);
          setTools([]);
          setComputer(null);
        }
      },
      onMessage: (message) => {
        switch (message.type) {
          case "state":
            return setState(message.payload);
          case "error":
            setInfo(null);
            return setNotice(message.payload.message);
          case "notice":
            setNotice(null);
            return setInfo(message.payload.message);
          case "chat":
            return setChat(message.payload);
          case "chat.delta": {
            const { itemId, text } = message.payload;
            return setChat((current) => ({ ...current, items: current.items.map((item) => (item.id === itemId && item.kind === "assistant" ? { ...item, text: item.text + text } : item)) }));
          }
          case "tools":
            return setTools(message.payload.tools);
          case "engine":
            return setEngineStatus(message.payload);
          case "computer":
            return setComputer(message.payload);
          case "extras":
            return setExtras(message.payload.items);
        }
      },
    });
    clientRef.current = client;
    client.start();
    return () => client.stop();
  }, [token]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!info) return;
    const timer = setTimeout(() => setInfo(null), 4000);
    return () => clearTimeout(timer);
  }, [info]);

  const actions = useMemo(() => {
    const send = (message: ClientMessage) => void clientRef.current?.send(message);
    return {
      sendChat: (text: string, attachments: string[]) => send(clientMessage("ui.chat.send", { text, attachments })),
      press: (tool: string, language: string) => send(clientMessage("ui.tool.press", { tool, language })),
      cancelChat: () => send(clientMessage("ui.chat.cancel", {})),
      clearChat: () => send(clientMessage("ui.chat.clear", {})),
      confirm: (planId: string, revision: number, approve: boolean) => send(clientMessage("ui.chat.confirm", { planId, revision, approve })),
      undo: (recordId: string) => send(clientMessage("ui.chat.undo", { recordId })),
      setEngine: (id: EngineId, model?: string) => send(clientMessage("ui.engine.set", { engine: id, model })),
      setAutonomy: (mode: "auto" | "ask") => send(clientMessage("ui.autonomy.set", { mode })),
      setWorkflow: (id: string, enabled: boolean) => send(clientMessage("ui.workflow.set", { id, enabled })),
      setQuestions: (allowed: boolean) => send(clientMessage("ui.questions.set", { allowed })),
      setInternal: (allowed: boolean) => send(clientMessage("ui.internal.set", { allowed })),
      answer: (itemId: string, answers: Array<{ chosen: number[]; text: string }>) => send(clientMessage("ui.chat.answer", { itemId, answers })),
      setApiKey: (key: string) => send(clientMessage("ui.engine.key.set", { key })),
      clearApiKey: () => send(clientMessage("ui.engine.key.clear", {})),
      checkComputer: () => send(clientMessage("ui.computer.check", {})),
      checkExtras: () => send(clientMessage("ui.extras.check", {})),
      extra: (id: string, action: ExtraAction) => send(clientMessage("ui.extra", { id, action })),
      signIn: (id: EngineId) => send(clientMessage("ui.engine.signin", { engine: id })),
      helper: (id: HelperId, action: "install" | "cancel" | "remove") => send(clientMessage("ui.helper", { id, action })),
    };
  }, []);

  return { status, state, notice, info, chat, engine, tools, computer, extras, ...actions };
}
