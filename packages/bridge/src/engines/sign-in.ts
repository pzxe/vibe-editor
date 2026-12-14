// How the person's own Claude Code is signed in, asked of Claude Code itself.
//
// `claude auth status` prints the kind of sign-in, never a token. Only the kind and the plan are
// taken from its answer; the e-mail address and organisation in it are not kept or logged. Vibe
// Editor never opens Claude Code's files. Signing in happens in Claude Code's own window, through
// Anthropic's own page.
//
// Nothing is hidden from Claude Code and no sign-in method of it is switched off. When it would
// use anything but the person's plan, this mode simply does not run, and says why.
import { execFile, spawn } from "node:child_process";
import path from "node:path";

export type SignIn =
  | { state: "checking" }
  /** a Claude subscription, through claude.ai */
  | { state: "plan"; plan: string }
  /** signed in, but requests would go another way: an API key, a token, a cloud provider */
  | { state: "other"; source: string }
  | { state: "signed-out" }
  /** Claude Code did not answer, or not in a way we understand */
  | { state: "unknown" };

/** Variables that make Claude Code use something other than its own login. Only their names are ever looked at. */
const OVERRIDES = ["ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY"];

const PLANS: Record<string, string> = { pro: "Pro", max: "Max", ultra: "Ultra", team: "Team", enterprise: "Enterprise" };
const word = (value: unknown) => (typeof value === "string" ? value.replace(/[^\w .-]/g, "").slice(0, 60) : "");

/** Reads what `claude auth status` printed. */
export function readSignIn(output: string, env: NodeJS.ProcessEnv): SignIn {
  let said: Record<string, unknown>;
  try {
    said = JSON.parse(output) as Record<string, unknown>;
  } catch {
    return { state: "unknown" };
  }
  if (!said || typeof said.loggedIn !== "boolean") return { state: "unknown" };
  const override = OVERRIDES.find((name) => env[name]);
  if (override) return { state: "other", source: override };
  if (!said.loggedIn) return { state: "signed-out" };
  // Present when a key wins over the login, even though the login is still there.
  const key = word(said.apiKeySource);
  if (key && key !== "none") return { state: "other", source: key };
  if (said.apiProvider !== undefined && said.apiProvider !== "firstParty") return { state: "other", source: word(said.apiProvider) || "another provider" };
  if (said.authMethod !== "claude.ai") return { state: "other", source: word(said.authMethod) || "another sign-in" };
  return { state: "plan", plan: PLANS[String(said.subscriptionType)] ?? (word(said.subscriptionType) || "Claude") };
}

export interface ClaudeAccount {
  readonly current: SignIn;
  check(): Promise<SignIn>;
  /** Opens Claude Code's own sign-in, in its own window. */
  openSignIn(): void;
}

export function claudeAccount(executable: string, env: NodeJS.ProcessEnv): ClaudeAccount {
  let current: SignIn = { state: "checking" };
  let asking: Promise<SignIn> | null = null;
  return {
    get current() {
      return current;
    },
    check() {
      asking ??= new Promise<SignIn>((resolve) => {
        // When signed out it prints the same thing and ends with an error code, so the code is not looked at.
        execFile(executable, ["auth", "status", "--json"], { env, windowsHide: true, timeout: 20_000 }, (_error, stdout) => resolve(readSignIn(stdout, env)));
      }).then((found) => {
        current = found;
        asking = null;
        return found;
      });
      return asking;
    },
    openSignIn() {
      if (process.platform !== "win32") return;
      // "start" gives it a window of its own, where the person can see and answer it.
      const cmd = path.join(env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe");
      spawn(cmd, ["/d", "/s", "/c", `"start "Claude Code" "${executable}" auth login --claudeai"`], { env, detached: true, stdio: "ignore", windowsHide: true, windowsVerbatimArguments: true }).on("error", () => {}).unref();
    },
  };
}
