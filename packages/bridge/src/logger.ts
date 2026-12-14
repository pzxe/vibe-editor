// Structured JSON-lines logging with secret redaction. Nothing that looks like a
// credential may reach the console or the log file.
import fs from "node:fs";
import path from "node:path";

const SECRET_KEY = /token|authorization|api[-_]?key|secret|password|credential/i;
const SECRET_VALUE = /(sk-ant-[A-Za-z0-9_-]{8,})|(Bearer\s+[A-Za-z0-9._~+/=-]{8,})/g;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[truncated]";
  if (typeof value === "string") return value.replace(SECRET_VALUE, "[redacted]");
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  if (value instanceof Error) return { name: value.name, message: redact(value.message, depth + 1) };
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key] = SECRET_KEY.test(key) ? "[redacted]" : redact(inner, depth + 1);
    }
    return out;
  }
  return value;
}

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface Logger {
  debug(event: string, data?: Record<string, unknown>): void;
  info(event: string, data?: Record<string, unknown>): void;
  warn(event: string, data?: Record<string, unknown>): void;
  error(event: string, data?: Record<string, unknown>): void;
}

export interface LoggerOptions {
  /** directory for bridge.log; omit to log to the console only */
  dir?: string;
  console?: boolean;
  maxBytes?: number;
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const file = options.dir ? path.join(options.dir, "bridge.log") : null;
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
  if (options.dir) fs.mkdirSync(options.dir, { recursive: true });

  const write = (level: LogLevel, event: string, data?: Record<string, unknown>) => {
    const line = JSON.stringify({ at: new Date().toISOString(), level, event, ...(redact(data ?? {}) as object) });
    if (options.console !== false) {
      (level === "error" || level === "warn" ? console.error : console.log)(line);
    }
    if (!file) return;
    try {
      // single-file rotation: keep one previous log
      if (fs.existsSync(file) && fs.statSync(file).size > maxBytes) fs.renameSync(file, `${file}.1`);
      fs.appendFileSync(file, line + "\n");
    } catch {
      // logging must never crash the bridge
    }
  };

  return {
    debug: (event, data) => write("debug", event, data),
    info: (event, data) => write("info", event, data),
    warn: (event, data) => write("warn", event, data),
    error: (event, data) => write("error", event, data),
  };
}
