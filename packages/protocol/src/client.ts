// Reconnecting, authenticating WebSocket client. Used by the UI, the simulated Premiere,
// and (later) the UXP panel host. Relies only on the standard global WebSocket.
import { clientMessage, parseServerMessage } from "./index.ts";
import type { ClientMessage, ServerMessage } from "./index.ts";

export type ClientStatus = "connecting" | "authenticating" | "online" | "offline" | "rejected";

export interface BridgeClientOptions {
  /** e.g. ws://127.0.0.1:47600/ws */
  url: string;
  token: string;
  onMessage: (message: ServerMessage) => void;
  onStatus?: (status: ClientStatus, detail?: string) => void;
  /** Sent right after authentication succeeds, on every (re)connection. */
  onAuthenticated?: (client: BridgeClient) => void;
  minRetryMs?: number;
  maxRetryMs?: number;
}

export class BridgeClient {
  private readonly options: BridgeClientOptions;
  private socket: WebSocket | null = null;
  private retryMs: number;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  status: ClientStatus = "offline";

  constructor(options: BridgeClientOptions) {
    this.options = options;
    this.retryMs = options.minRetryMs ?? 500;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.socket?.close();
    this.socket = null;
    this.setStatus("offline");
  }

  /** Returns false when the message could not be sent because the client is not online. */
  send(message: ClientMessage): boolean {
    if (this.status !== "online" || !this.socket) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  private setStatus(status: ClientStatus, detail?: string): void {
    if (this.status === status && !detail) return;
    this.status = status;
    this.options.onStatus?.(status, detail);
  }

  private connect(): void {
    if (this.stopped) return;
    this.setStatus("connecting");
    let socket: WebSocket;
    try {
      socket = new WebSocket(this.options.url);
    } catch (error) {
      this.scheduleRetry(String(error));
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      this.setStatus("authenticating");
      socket.send(JSON.stringify(clientMessage("auth", { token: this.options.token })));
    };

    socket.onmessage = (event) => {
      const message = parseServerMessage(String(event.data));
      if (!message) return; // not a valid protocol message: ignore
      if (message.type === "auth.ok") {
        this.retryMs = this.options.minRetryMs ?? 500;
        this.setStatus("online");
        this.options.onAuthenticated?.(this);
      } else if (message.type === "auth.error") {
        // Bad or revoked token: retrying will not help. The owner must pair again.
        this.stopped = true;
        this.setStatus("rejected", message.payload.reason);
        socket.close();
        return;
      }
      this.options.onMessage(message);
    };

    socket.onclose = () => {
      if (this.socket === socket) this.socket = null;
      if (this.stopped) return;
      this.scheduleRetry();
    };

    socket.onerror = () => {
      // onclose follows and handles the retry
    };
  }

  private scheduleRetry(detail?: string): void {
    if (this.stopped) return;
    this.setStatus("offline", detail);
    const delay = this.retryMs;
    this.retryMs = Math.min(this.retryMs * 2, this.options.maxRetryMs ?? 5000);
    this.retryTimer = setTimeout(() => this.connect(), delay);
  }
}
