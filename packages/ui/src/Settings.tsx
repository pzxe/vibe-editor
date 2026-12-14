// The Settings page. Choosing Claude, its model and the API key is in the small window under the
// Claude button (EnginePopover in Chat.tsx), not here.
import { Computer } from "./Computer.tsx";
import type { BridgeConnection } from "./bridge.ts";
import { LANGUAGES } from "./i18n/translate.ts";
import { useI18n } from "./i18n/react.tsx";

/** The language of the whole interface. Also in the small window under the Claude button. */
export function LanguagePicker() {
  const { t, language, setLanguage } = useI18n();
  return (
    <>
        <select className="language" aria-label={t("settings.language")} value={language.code} onChange={(event) => setLanguage(event.target.value)}>
          {LANGUAGES.map((choice) => (
            <option key={choice.code} value={choice.code} lang={choice.code}>
              {choice.name}
            </option>
          ))}
        </select>
        {language.draft && <p className="sheet-note sheet-note-below">{t("settings.draft")}</p>}
    </>
  );
}

export function Settings({ connection }: { connection: BridgeConnection }) {
  const { t, tb, language } = useI18n();
  const status = connection.engine;
  return (
    <div className="page">
      <div className="column">
        <section className="card">
          <h2>{t("settings.language")}</h2>
          <LanguagePicker />
        </section>

        {status && (
          <section className="card">
            <h2>{t("settings.changes")}</h2>
            <div className="toggles">
              <label className="toggle">
                <input type="checkbox" aria-label={t("settings.ask")} checked={status.autonomy === "ask"} onChange={(event) => connection.setAutonomy(event.target.checked ? "ask" : "auto")} />
                <span>
                  {t("settings.ask")}
                  <span className="toggle-detail">{t("settings.askHelp")}</span>
                </span>
              </label>
              <label className="toggle">
                <input type="checkbox" aria-label={t("settings.questions")} checked={status.questions} onChange={(event) => connection.setQuestions(event.target.checked)} />
                <span>
                  {t("settings.questions")}
                  <span className="toggle-detail">{t("settings.questionsHelp")}</span>
                </span>
              </label>
              <label className="toggle">
                <input type="checkbox" aria-label={t("settings.internal")} checked={status.internal.allowed} onChange={(event) => connection.setInternal(event.target.checked)} />
                <span>
                  {t("settings.internal")}
                  <span className="toggle-detail">{t("settings.internalHelp")}</span>
                </span>
              </label>
            </div>
          </section>
        )}

        {status && status.workflows.length > 0 && (
          <section className="card">
            <h2>{t("settings.workflows")}</h2>
            <p className="sheet-note">{t("settings.workflowsHelp")}</p>
            <div className="workflows">
              {status.workflows.map((workflow) => (
                <label key={workflow.id} className={workflow.available ? "toggle" : "toggle toggle-off"}>
                  <input type="checkbox" aria-label={tb(workflow.title)} checked={workflow.enabled} onChange={(event) => connection.setWorkflow(workflow.id, event.target.checked)} />
                  <span>
                    {tb(workflow.title)}
                    {!workflow.builtIn && <span className="tag">{t("settings.addedByYou")}</span>}
                    {workflow.enabled && !workflow.available && <span className="tag tag-warn">{t("settings.cannotRun")}</span>}
                    <span className="toggle-detail">{tb(workflow.description)}</span>
                    {workflow.enabled && !workflow.available && workflow.reason && <span className="toggle-detail">{tb(workflow.reason)}</span>}
                    {!workflow.builtIn && <span className="toggle-detail">{t("settings.uses", { tools: workflow.needs.map((need) => tb(need.title)).join(language.dir === "rtl" ? "، " : ", ") })}{workflow.needs.some((need) => need.risk === "remove") ? ` ${t("settings.canRemove")}` : ""}</span>}
                  </span>
                </label>
              ))}
            </div>
          </section>
        )}

        <section className="card">
          <Computer connection={connection} />
        </section>
      </div>
    </div>
  );
}
