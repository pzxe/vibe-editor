// About: what this is, where it lives on GitHub, and sending a suggestion or a problem there.
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useI18n } from "./i18n/react.tsx";

interface AboutInfo {
  version: string;
  owner: string | null;
  repository: string | null;
  github: { way: "app" | "browser" | "none"; signedIn: boolean; code: string | null; error: string | null };
}

type Page = "repository" | "issues" | "profile" | "device";

export function About({ token }: { token: string }) {
  const { t, tb } = useI18n();
  const [info, setInfo] = useState<AboutInfo | null>(null);
  const [kind, setKind] = useState<"suggestion" | "problem" | null>(null);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [log, setLog] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<"sent" | "opened" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const ask = useCallback(
    async <T,>(path: string, body?: object): Promise<T | null> => {
      try {
        const response = await fetch(`/api/${path}`, {
          method: body ? "POST" : "GET",
          headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        const answer = (await response.json()) as T & { error?: string };
        if (response.ok) return answer;
        setProblem(answer.error ?? String(response.status));
      } catch {
        setProblem("Could not reach the bridge. Is it still running?");
      }
      return null;
    },
    [token],
  );
  const refresh = useCallback(async () => {
    const next = await ask<AboutInfo>("about");
    if (next) setInfo(next);
  }, [ask]);
  useEffect(() => void refresh(), [refresh]);

  // while the person types the code on GitHub's page
  const waiting = info?.github.code != null;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void refresh(), 2000);
    return () => clearInterval(timer);
  }, [waiting, refresh]);

  if (!info) return <div className="about">{problem && <p className="error column" role="alert">{tb(problem)}</p>}</div>;
  const { github } = info;
  const open = (page: Page) => void ask("open", { page });

  const choose = async (next: "suggestion" | "problem") => {
    setKind(next);
    setDone(null);
    setProblem(null);
    if (next === "problem") setLog((await ask<{ log: string }>("feedback/log"))?.log ?? "");
  };

  const sign = async (way: "signin" | "signout") => {
    setProblem(null);
    const next = await ask<AboutInfo>(`feedback/${way}`, {});
    if (next) setInfo(next);
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const answer = await ask<{ sent: boolean }>("feedback/send", { kind, title, text, log: kind === "problem" && log.trim() ? log : null });
    setBusy(false);
    if (!answer) return void refresh();
    setDone(answer.sent ? "sent" : "opened");
    if (answer.sent) {
      setTitle("");
      setText("");
      setKind(null);
    }
  };

  const error = problem ?? github.error;
  const needsSignIn = github.way === "app" && !github.signedIn;
  return (
    <div className="about">
      <div className="column">
        <div className="about-head">
          <span className="brand-mark" aria-hidden="true" />
          <div>
            <h1>Vibe Editor</h1>
            <span className="muted">{t("about.version", { version: info.version })}</span>
          </div>
        </div>
        <p>{t("about.text")}</p>
        <div className="about-row">
          {info.repository && (
            <>
              <button className="button" type="button" onClick={() => open("repository")}>
                {t("about.repository")}
              </button>
              <button className="button" type="button" onClick={() => open("repository")}>
                ★ {t("about.star")}
              </button>
            </>
          )}
          {info.owner && (
            <button className="button" type="button" onClick={() => open("profile")}>
              {t("about.profile")}
            </button>
          )}
        </div>

        {github.way === "none" ? (
          <p className="about-note">{t("about.noRepository")}</p>
        ) : (
          <>
            <div className="about-row">
              {(["suggestion", "problem"] as const).map((choice) => (
                <button key={choice} className={kind === choice ? "button button-primary" : "button"} type="button" aria-pressed={kind === choice} onClick={() => void choose(choice)}>
                  {t(choice === "problem" ? "about.report" : "about.suggest")}
                </button>
              ))}
              <button className="link" type="button" onClick={() => open("issues")}>
                {t("about.see")}
              </button>
            </div>

            {kind && needsSignIn && (
              <div className="about-form">
                <p className="about-note">{t("about.signInHelp")}</p>
                {github.code ? (
                  <>
                    <p>{t("about.code")}</p>
                    <span className="about-code" dir="ltr">{github.code}</span>
                  </>
                ) : (
                  <div>
                    <button className="button button-primary" type="button" onClick={() => void sign("signin")}>
                      {t("about.signIn")}
                    </button>
                  </div>
                )}
              </div>
            )}

            {kind && !needsSignIn && (
              <form className="about-form" onSubmit={send}>
                <input aria-label={t("about.subject")} placeholder={t("about.subject")} dir="auto" required minLength={3} maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
                <textarea aria-label={t("about.details")} placeholder={t("about.details")} dir="auto" rows={5} maxLength={20000} value={text} onChange={(event) => setText(event.target.value)} />
                {kind === "problem" && (
                  <>
                    <label htmlFor="about-log">{t("about.log")}</label>
                    <textarea id="about-log" className="about-log" dir="ltr" rows={8} spellCheck={false} value={log} onChange={(event) => setLog(event.target.value)} />
                    <p className="about-note">
                      {t("about.logHelp")} {github.way === "browser" && t("about.logEnd")}
                    </p>
                  </>
                )}
                <p className="about-note">{t("about.public")}</p>
                <div>
                  <button className="button button-primary" type="submit" disabled={busy}>
                    {t(busy ? "about.sending" : github.way === "app" ? "about.send" : "about.browser")}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
        {done && <p role="status">{t(done === "sent" ? "about.sent" : "about.opened")}</p>}
        {error && (
          <p className="error" role="alert">
            {tb(error)}
          </p>
        )}
        {github.signedIn && (
          <div>
            <button className="link" type="button" onClick={() => void sign("signout")}>
              {t("about.signOut")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
