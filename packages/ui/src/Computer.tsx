// "This computer" in Settings: what was found here, how far Premiere is from being ready, and what can be downloaded.
import { useEffect } from "react";
import type { HelperInfo, PremiereStep } from "@vibe/protocol";
import type { BridgeConnection } from "./bridge.ts";
import { useI18n } from "./i18n/react.tsx";
import type { MessageKey } from "./i18n/en.ts";

// Product names are the same in every language.
const NAMES: Record<string, string | { key: MessageKey }> = {
  bridge: "Vibe Editor",
  premiere: "Premiere Pro",
  "claude-code": "Claude Code",
  ffmpeg: "FFmpeg",
  browser: { key: "check.browser" },
  speech: { key: "check.speech" },
  gpu: { key: "check.gpu" },
};
const HELPERS: Record<HelperInfo["id"], { name: MessageKey; help: MessageKey }> = {
  speech: { name: "check.speech", help: "helper.speechHelp" },
  "speech-accurate": { name: "helper.accurate", help: "helper.accurateHelp" },
};

const MARKS: Record<PremiereStep["state"], string> = { ok: "✓", no: "✕", unknown: "?", waiting: "–" };

const megabytes = (bytes: number) => Math.max(1, Math.round(bytes / 1_000_000));

export function Computer({ connection }: { connection: BridgeConnection }) {
  const { t, tb } = useI18n();
  const { computer, checkComputer, helper } = connection;
  useEffect(checkComputer, [checkComputer]);
  if (!computer) return null;
  const downloading = computer.helpers.some((item) => item.state === "downloading");

  return (
    <>
      <div className="computer-head">
        <h2>{t("settings.computer")}</h2>
        <button className="link" type="button" onClick={checkComputer}>
          {t("settings.checkAgain")}
        </button>
      </div>
      <ul className="checks">
        {computer.checks.map((check) => {
          const name = NAMES[check.id];
          const simulated = check.id === "premiere" && connection.state?.executor?.capabilities.simulated;
          return (
            <li key={check.id} className={check.ok ? "check" : "check check-missing"}>
              <span>{name === undefined ? check.id : typeof name === "string" ? name : t(name.key)}</span>
              <span className="check-detail">{simulated ? t("place.simulated") : tb(check.detail)}</span>
              {check.hint && <span className="check-hint">{tb(check.hint)}</span>}
              {check.id === "premiere" && computer.premiere.length > 0 && (
                <ol className="steps">
                  {computer.premiere.map((step) => (
                    <li key={step.id} className={`step step-${step.state}`}>
                      <span aria-hidden="true">{MARKS[step.state]}</span>
                      <span>
                        {t(`premiere.${step.id}`)}
                        {(step.detail || step.state !== "ok") && <span className="step-detail">{step.detail ? tb(step.detail) : t("premiere.later")}</span>}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </li>
          );
        })}
      </ul>
      {computer.helpers.map((item) => {
        const { name, help } = HELPERS[item.id];
        const download = t("helper.download", { size: megabytes(item.bytes) });
        return (
          <div key={item.id} className="helper">
            <span className="helper-name">{t(name)}</span>
            {item.state === "absent" && (
              <button className="button" type="button" disabled={downloading} aria-label={`${t(name)}: ${download}`} onClick={() => helper(item.id, "install")}>
                {download}
              </button>
            )}
            {item.state === "downloading" && (
              <button className="button" type="button" onClick={() => helper(item.id, "cancel")}>
                {t("confirm.no")}
              </button>
            )}
            {item.state === "installed" && (
              <button className="link link-bad" type="button" aria-label={`${t(name)}: ${t("settings.keyRemove")}`} onClick={() => helper(item.id, "remove")}>
                {t("settings.keyRemove")}
              </button>
            )}
            <span className="check-hint" role={item.state === "downloading" ? "status" : undefined}>
              {item.state === "downloading" ? t("helper.progress", { percent: Math.floor((item.done / item.bytes) * 100) }) : item.state === "installed" ? t("helper.installed") : t(help)}
            </span>
            {item.error && (
              <span className="check-hint helper-error" role="alert">
                {tb(item.error)}
              </span>
            )}
          </div>
        );
      })}
    </>
  );
}
