// The Tools view: everything Vibe Editor can do, in groups, with a search. Pressing one does its
// job at once; what comes of it is shown here, above the list. Every edit still goes through the
// same checks, gets a checkpoint and can be undone.
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { ChatState, ToolInfo, WorkflowInfo } from "@vibe/protocol";
import { Icon } from "./Icon.tsx";
import { useI18n } from "./i18n/react.tsx";
import { GROUPS, groupOf, matches } from "./tool-groups.ts";
import type { MessageKey } from "./i18n/en.ts";

interface Entry {
  id: string;
  title: string;
  description: string;
  available: boolean;
  reason: string | null;
}

/** What the tool pressed last is doing, or what came of it. */
function Press({ chat, onStop, children }: { chat: ChatState; onStop: () => void; children: ReactNode }) {
  const { t, tb } = useI18n();
  const card = useRef<HTMLElement>(null);
  const press = chat.press!;
  const working = press.status === "working";
  // A press further down the list: bring its result into view.
  // (Braces on purpose: newer browsers return a promise from scrollIntoView, which is no clean-up function.)
  useEffect(() => {
    card.current?.scrollIntoView({ block: "nearest" });
  }, [press.tool, press.status]);
  return (
    <section ref={card} className={`press press-${press.status}`} aria-label={tb(press.title)}>
      <div className="press-head">
        {working ? (
          <span className="pulse" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        ) : (
          <span className={press.status === "done" ? "dot dot-ok" : "dot dot-warn"} aria-hidden="true" />
        )}
        <strong>{tb(press.title)}</strong>
        <span className="press-state" role="status">
          {working ? tb(chat.activity ?? "Working") : t(press.status === "done" ? "press.done" : press.status === "waiting" ? "press.waiting" : "press.problem")}
        </span>
        {working && (
          <button className="button" type="button" onClick={onStop}>
            {t("chat.stop")}
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

/** The view is being rebuilt. While this is true it can be opened and seen, blurred, and nothing in it can be pressed. */
const LOCKED = true;

interface ToolsProps {
  tools: ToolInfo[];
  workflows: WorkflowInfo[];
  chat: ChatState;
  online: boolean;
  /** a problem to show, if there is one */
  problem: string | null;
  onPress: (id: string) => void;
  onStop: () => void;
  /** what came of the press, drawn the way the chat draws it */
  children: ReactNode;
}

export function Tools({ tools, workflows, chat, online, problem, onPress, onStop, children }: ToolsProps) {
  const { t, tb } = useI18n();
  const [query, setQuery] = useState("");
  const entries = (list: Entry[]) =>
    list
      .map((entry) => ({ ...entry, shown: { title: tb(entry.title), description: tb(entry.description) } }))
      .filter((entry) => matches(query, [entry.shown.title, entry.shown.description, entry.title, entry.description]));
  const sections: Array<{ key: MessageKey; list: ReturnType<typeof entries> }> = [
    {
      key: "tools.group.workflows",
      list: entries(workflows.map((flow) => ({ id: `workflow:${flow.id}`, title: flow.title, description: flow.description, available: flow.enabled && flow.available, reason: flow.enabled ? flow.reason : "Its workflow is switched off in Settings." }))),
    },
    ...GROUPS.map((group) => ({ key: `tools.group.${group}` as const, list: entries(tools.filter((tool) => groupOf(tool) === group).map((tool) => ({ ...tool, id: tool.name }))) })),
  ];
  const shown = sections.filter((section) => section.list.length > 0);

  const list = (
    <div className="tools">
      <div className="column">
        <div className="tools-search">
          <Icon name="search" />
          <input type="search" value={query} disabled={LOCKED} onChange={(event) => setQuery(event.target.value)} placeholder={t("tools.search")} aria-label={t("tools.search")} dir={query === "" ? undefined : "auto"} />
        </div>
        <p className="tools-help">{t("tools.help")}</p>
        {problem && (
          <div className="toast toast-bad" role="alert">
            {problem}
          </div>
        )}
        {chat.press && !LOCKED && (
          <Press chat={chat} onStop={onStop}>
            {children}
          </Press>
        )}
        {shown.length === 0 && query !== "" && <p className="tools-none">{t("tools.none", { query })}</p>}
        {shown.map((section) => (
          <section key={section.key}>
            <h2>{t(section.key)}</h2>
            <div className="tools-grid">
              {section.list.map((entry) => (
                <button key={entry.id} className="tool" type="button" disabled={LOCKED || !entry.available || !online || chat.busy} onClick={() => onPress(entry.id)}>
                  <span className="tool-title">{entry.shown.title}</span>
                  <span className="tool-detail">{entry.shown.description}</span>
                  {!entry.available && <span className="tool-why">{entry.reason ? tb(entry.reason) : t("tools.unavailable")}</span>}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
  if (!LOCKED) return list;
  return (
    <div className="tools-locked">
      {/* a picture only: not for the pointer, the keyboard or a screen reader */}
      <div className="tools-behind" aria-hidden="true">
        {list}
      </div>
      <div className="tools-soon" role="status">
        <h1>{t("tools.soon")}</h1>
        <p>{t("tools.soonHelp")}</p>
      </div>
    </div>
  );
}
