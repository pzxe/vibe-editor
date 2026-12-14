// Suggestions and problem reports, posted as issues in the project's own GitHub repository.
//
// They are posted as the person who wrote them, with their own GitHub account: they sign in once on
// github.com with GitHub's "device flow" (a short code typed into GitHub's page). No key of the
// project's is in this program, because anyone could take it out and post in the project's name.
// GitHub's token for them is kept like the API key: encrypted for the Windows account, never shown.
//
// Issues are public. So the person sees the exact text first, log included, and can change it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import type { Logger } from "../logger.ts";
import { redact } from "../logger.ts";
import type { SecretStore } from "../secrets/store.ts";

export const GITHUB_TOKEN = "github-token";

/** repository.json, beside the program: which repository this copy belongs to. */
export const RepositorySchema = z.object({
  owner: z.string().regex(/^[A-Za-z0-9-]{1,39}$/).nullable(),
  /** null until the repository exists */
  name: z.string().regex(/^[\w.-]{1,100}$/).nullable(),
  /** the public id of the project's GitHub App. Not a secret. null: issues are finished in the browser */
  appClientId: z.string().regex(/^[\w.]{5,64}$/).nullable(),
  /** The chat may run the person's own Claude Code. Off in what is published, until Anthropic has answered (docs/ANTHROPIC_TERMS.md). */
  inChatClaudeCode: z.boolean().default(false),
});
export type Repository = z.infer<typeof RepositorySchema>;

export function readRepository(file: string | undefined): Repository {
  try {
    return RepositorySchema.parse(JSON.parse(fs.readFileSync(file!, "utf8")));
  } catch {
    return { owner: null, name: null, appClientId: null, inChatClaudeCode: false };
  }
}

export const IssueSchema = z.object({
  kind: z.enum(["suggestion", "problem"]),
  title: z.string().trim().min(3).max(200),
  text: z.string().max(20_000),
  /** the log as the person saw and left it; null: none */
  log: z.string().max(400_000).nullable(),
});
export type Issue = z.infer<typeof IssueSchema>;

const ISSUE_CHARS = 60_000; // GitHub takes 65,536 in one text
const LOG_CHARS = 200_000;

/** Takes out what could say who the person is or what they work on. Also applied to what they edited. */
export function withoutPersonal(text: string, env: NodeJS.ProcessEnv = process.env): string {
  let clean = String(redact(text));
  // Paths first: file and folder names are the person's own. The kind of file is kept, it can matter.
  clean = clean.replace(/(?<![A-Za-z])[A-Za-z]:(?:\\\\|\\|\/)[^"<>|\r\n*?]*/g, (found) => `[path${/\.[A-Za-z0-9]{1,5}$/.exec(found.trimEnd())?.[0] ?? ""}]`);
  clean = clean.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[e-mail]").replace(/\bgh[a-z]_[A-Za-z0-9]{10,}|\bgithub_pat_\w{10,}|\bAIza[\w-]{20,}|\bsk[-_][\w-]{12,}/g, "[redacted]");
  for (const name of [env.USERNAME, env.COMPUTERNAME, os.userInfo().username]) {
    if (name && name.length >= 3) clean = clean.replace(new RegExp(`(?<!\\w)${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`, "gi"), "[name]");
  }
  return clean;
}

/** The last part of the program's log, ready to be looked at. */
export function logForReport(dataDir: string): string {
  const read = (name: string) => {
    try {
      return fs.readFileSync(path.join(dataDir, "logs", name), "utf8");
    } catch {
      return "";
    }
  };
  const all = withoutPersonal((read("bridge.log.1") + read("bridge.log")).slice(-LOG_CHARS * 2));
  return all.length <= LOG_CHARS ? all : all.slice(all.indexOf("\n", all.length - LOG_CHARS) + 1);
}

export class FeedbackError extends Error {}
const SIGN_IN_FAILED = "Signing in to GitHub did not finish. Try again.";

export interface GitHubState {
  /** "app": sent from here. "browser": finished on GitHub's page. "none": the repository does not exist yet */
  way: "app" | "browser" | "none";
  signedIn: boolean;
  /** the code to type on GitHub's page while signing in */
  code: string | null;
  error: string | null;
}

interface Options {
  repository: Repository;
  secrets: SecretStore;
  log: Logger;
  /** opens one of GitHub's pages in the person's browser */
  open: (url: string) => void;
  version: string;
  fetch?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
}

export class Feedback {
  private readonly o: Options;
  private code: string | null = null;
  private error: string | null = null;
  private attempt = 0;

  constructor(options: Options) {
    this.o = options;
  }

  get url(): string | null {
    const { owner, name } = this.o.repository;
    return owner && name ? `https://github.com/${owner}/${name}` : null;
  }

  state(): GitHubState {
    const way = !this.url ? "none" : this.o.repository.appClientId ? "app" : "browser";
    return { way, signedIn: way === "app" && this.o.secrets.get(GITHUB_TOKEN) !== null, code: this.code, error: this.error };
  }

  private async form(url: string, body: Record<string, string>): Promise<Record<string, unknown>> {
    const response = await (this.o.fetch ?? fetch)(url, { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    return (await response.json()) as Record<string, unknown>;
  }

  /** Starts signing in. Resolves once there is a code to type; the rest goes on by itself. */
  async signIn(): Promise<void> {
    const client_id = this.o.repository.appClientId;
    if (!client_id || !this.url) throw new FeedbackError("GitHub could not be reached. Try again later.");
    const mine = ++this.attempt;
    this.error = null;
    const begun = await this.form("https://github.com/login/device/code", { client_id }).catch(() => ({}) as Record<string, unknown>);
    if (typeof begun.user_code !== "string" || typeof begun.device_code !== "string") throw new FeedbackError("GitHub could not be reached. Try again later.");
    this.code = begun.user_code;
    this.o.open("https://github.com/login/device");
    void this.waitForPerson(mine, client_id, begun.device_code, Number(begun.interval) || 5, Number(begun.expires_in) || 900);
  }

  private async waitForPerson(mine: number, client_id: string, device_code: string, seconds: number, expires: number): Promise<void> {
    const until = Date.now() + expires * 1000;
    let problem: string | null = SIGN_IN_FAILED;
    while (Date.now() < until) {
      await (this.o.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms).unref())))(seconds * 1000);
      if (mine !== this.attempt) return;
      const answer = await this.form("https://github.com/login/oauth/access_token", { client_id, device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }).catch(() => ({ error: "authorization_pending" }) as Record<string, unknown>);
      if (mine !== this.attempt) return;
      if (typeof answer.access_token === "string") {
        this.keep(answer);
        this.o.log.info("feedback.signed_in");
        problem = null;
        break;
      }
      if (answer.error === "slow_down") seconds += 5;
      else if (answer.error !== "authorization_pending") {
        break;
      }
    }
    this.code = null;
    this.error = problem;
  }

  /** GitHub's tokens last eight hours; the second one fetches the next. */
  private keep(answer: Record<string, unknown>): void {
    this.o.secrets.set(GITHUB_TOKEN, JSON.stringify({ access: answer.access_token, refresh: typeof answer.refresh_token === "string" ? answer.refresh_token : null }));
  }

  private tokens(): { access: string; refresh: string | null } | null {
    const kept = this.o.secrets.get(GITHUB_TOKEN);
    return kept ? (JSON.parse(kept) as { access: string; refresh: string | null }) : null;
  }

  private async renew(refresh_token: string): Promise<boolean> {
    let answer: Record<string, unknown>;
    try {
      answer = await this.form("https://github.com/login/oauth/access_token", { client_id: this.o.repository.appClientId!, grant_type: "refresh_token", refresh_token });
    } catch {
      throw new FeedbackError("GitHub could not be reached. Try again later."); // still signed in
    }
    if (typeof answer.access_token !== "string") return false;
    this.keep(answer);
    return true;
  }

  signOut(): void {
    this.attempt++;
    this.code = null;
    this.error = null;
    this.o.secrets.delete(GITHUB_TOKEN);
  }

  /** Posts the issue, or opens GitHub's own form with it filled in. Gives back its address when it was posted. */
  async send(issue: Issue, about: string): Promise<{ sent: boolean; url: string | null }> {
    const { way } = this.state();
    if (way === "none") throw new FeedbackError("GitHub could not be reached. Try again later.");
    const title = `${issue.kind === "problem" ? "[Problem]" : "[Suggestion]"} ${withoutPersonal(issue.title)}`;
    const intro = `${withoutPersonal(issue.text)}\n\n---\n${about}`;
    const log = issue.log === null ? "" : withoutPersonal(issue.log).trim();
    const label = issue.kind === "problem" ? "bug" : "enhancement";
    if (way === "browser") {
      // An address holds only a few thousand characters, so only the end of the log fits.
      const body = log ? `${intro}\n\n${block(log.slice(-2500))}` : intro;
      const address = (text: string) => `${this.url}/issues/new?${new URLSearchParams({ title, body: text, labels: label })}`;
      this.o.open(address(body).length < 7500 ? address(body) : address(intro.slice(0, 1500)));
      return { sent: false, url: null };
    }
    const pieces: string[] = [];
    for (let i = 0; i < log.length; i += ISSUE_CHARS) pieces.push(log.slice(i, i + ISSUE_CHARS));
    const first = pieces[0] !== undefined && intro.length + pieces[0].length < ISSUE_CHARS ? `${intro}\n\n${block(pieces.shift()!)}` : intro;
    const { owner, name } = this.o.repository;
    const posted = await this.post(`/repos/${owner}/${name}/issues`, { title, body: first, labels: [label] });
    const number = Number(posted.number);
    if (!Number.isInteger(number)) throw new FeedbackError("GitHub did not answer. Look at the repository before sending again.");
    for (const [i, piece] of pieces.entries()) await this.post(`/repos/${owner}/${name}/issues/${number}/comments`, { body: `Log, part ${i + 1} of ${pieces.length}\n\n${block(piece)}` });
    this.o.log.info("feedback.sent", { kind: issue.kind, number });
    return { sent: true, url: `${this.url}/issues/${number}` };
  }

  private async post(where: string, body: object, renewed = false): Promise<Record<string, unknown>> {
    const token = this.tokens();
    if (!token) throw new FeedbackError("The GitHub sign-in has ended. Sign in again.");
    let response: Response;
    try {
      response = await (this.o.fetch ?? fetch)(`https://api.github.com${where}`, {
        method: "POST",
        headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token.access}`, "Content-Type": "application/json", "User-Agent": "VibeEditor", "X-GitHub-Api-Version": "2022-11-28" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      // Not tried again by itself: it may have arrived.
      throw new FeedbackError("GitHub did not answer. Look at the repository before sending again.");
    }
    if (response.ok) return (await response.json()) as Record<string, unknown>;
    this.o.log.warn("feedback.refused", { status: response.status });
    if (response.status === 401) {
      // Refused before anything was posted, so it is safe to ask again with a new token.
      if (!renewed && token.refresh && (await this.renew(token.refresh))) return this.post(where, body, true);
      this.o.secrets.delete(GITHUB_TOKEN);
      throw new FeedbackError("The GitHub sign-in has ended. Sign in again.");
    }
    throw new FeedbackError(`GitHub refused it (${response.status}).`);
  }
}

/** A fence longer than any in the text, so the log cannot break out of it. */
function block(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}text\n${text}\n${fence}`;
}
