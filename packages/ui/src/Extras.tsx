// The Plugins view: plugins and packs by other makers, installed into Premiere one by one.
// What is downloading shows a bar; what is installed says where Premiere has it.
import { useEffect, useState } from "react";
import type { ExtraAction, ExtraGroup, ExtraInfo } from "@vibe/protocol";
import { Icon } from "./Icon.tsx";
import type { BridgeConnection } from "./bridge.ts";
import { useI18n } from "./i18n/react.tsx";
import { matches } from "./tool-groups.ts";

const GROUPS: ExtraGroup[] = ["editing", "effects", "sound", "looks", "overlays", "sfx"];
const SHOWN = ["all", "installed", "absent"] as const;

const megabytes = (bytes: number) => (bytes < 950_000 ? Math.max(0.1, bytes / 1_000_000).toFixed(1) : String(Math.round(bytes / 1_000_000)));

/** Where Premiere has it. Its menus and panels are named as in the English Premiere. */
function place({ kind, name }: ExtraInfo): string {
  switch (kind) {
    case "panel": return `Window > Extensions > ${name}`;
    case "uxp": return `Window > UXP Plugins > ${name}`;
    case "effect": return "Effects > Video Effects";
    case "sound": return "Effects > Audio Effects";
    case "look": return "Lumetri Color > Creative > Look";
    default: return "Graphics Templates";
  }
}

function Extra({ item, act }: { item: ExtraInfo; act: (action: ExtraAction) => void }) {
  const { t, tb } = useI18n();
  const busy = item.state === "waiting" || item.state === "downloading" || item.state === "installing";
  const percent = item.bytes > 0 ? Math.min(100, Math.floor((item.done / item.bytes) * 100)) : 0;
  const status = item.state === "waiting" ? t("extras.waiting") : item.state === "installing" ? t("extras.working") : t("helper.progress", { percent });
  const done = item.state === "installed";
  return (
    <li className={done ? "extra extra-installed" : "extra"}>
      <div className="extra-head">
        <h3>{item.name}</h3>
        {done && <span className="extra-mark">✓ {t("helper.installed")}</span>}
      </div>
      <p className="extra-about">{tb(item.about)}</p>
      <p className="extra-facts">
        <bdi>{item.publisher}</bdi>
        <bdi>{item.licence}</bdi>
        {item.bytes > 0 && <span>{t("extras.size", { size: megabytes(item.bytes) })}</span>}
      </p>
      {done && (
        <p className="extra-where">
          {item.kind === "media" ? t("extras.where.media") : item.kind === "installer" ? t("extras.where.installer", { name: item.name }) : <><bdi>{t("extras.in")}</bdi> <bdi dir="ltr">{place(item)}</bdi></>}
        </p>
      )}
      {item.kind === "link" && <p className="extra-where">{t("extras.linkHelp")}</p>}
      {item.error && (
        <p className={item.state === "unavailable" ? "extra-where" : "extra-error"} role={item.state === "unavailable" ? undefined : "alert"}>
          {tb(item.error)}
        </p>
      )}
      {busy && (
        <div className="extra-progress" role="status">
          <span className="extra-status">{status}</span>
          <progress aria-label={item.name} max={100} {...(item.state === "downloading" ? { value: percent } : item.state === "waiting" ? { value: 0 } : {})} />
        </div>
      )}
      <div className="extra-buttons">
        {item.state === "absent" && item.kind !== "link" && (
          <button className="button extra-install" type="button" aria-label={`${t("extras.install")}: ${item.name}`} onClick={() => act("install")}>
            {t("extras.install")}
          </button>
        )}
        {(item.state === "waiting" || item.state === "downloading") && (
          <button className="button" type="button" aria-label={`${t("confirm.no")}: ${item.name}`} onClick={() => act("cancel")}>
            {t("confirm.no")}
          </button>
        )}
        {done && item.kind === "media" && (
          <button className="button" type="button" onClick={() => act("open")}>
            {t("extras.open")}
          </button>
        )}
        {done && item.kind !== "uxp" && (
          <button className="button" type="button" aria-label={`${t("extras.remove")}: ${item.name}`} onClick={() => act("remove")}>
            {t("extras.remove")}
          </button>
        )}
        <button className="link" type="button" aria-label={`${t("extras.page")}: ${item.name}`} onClick={() => act("page")}>
          {t("extras.page")}
        </button>
      </div>
    </li>
  );
}

export function Extras({ connection }: { connection: BridgeConnection }) {
  const { t, tb } = useI18n();
  const { extras, checkExtras, extra } = connection;
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState<(typeof SHOWN)[number]>("all");
  useEffect(() => {
    checkExtras();
    // An installer that was opened finishes outside this window; look again when the person is back.
    window.addEventListener("focus", checkExtras);
    return () => window.removeEventListener("focus", checkExtras);
  }, [checkExtras]);

  const count = extras.filter((item) => item.state === "installed").length;
  const counts = { all: extras.length, installed: count, absent: extras.length - count };
  const visible = extras.filter((item) => (shown === "all" || (item.state === "installed") === (shown === "installed")) && matches(query, [item.name, item.publisher, item.about, tb(item.about), t(`extras.group.${item.group}`)]));

  return (
    <div className="tools">
      <div className="column">
      <p className="tools-help extras-help">{t("extras.help")}</p>
      <label className="tools-search">
        <Icon name="search" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("extras.search")} aria-label={t("extras.search")} />
      </label>
      <div className="extras-filter" role="group" aria-label={t("extras.show")}>
        {SHOWN.map((name) => (
          <button key={name} type="button" className="extras-chip" aria-pressed={shown === name} onClick={() => setShown(name)}>
            {t(`extras.${name}`)} <span>{counts[name]}</span>
          </button>
        ))}
      </div>
      {visible.length === 0 && <p className="tools-none">{t("extras.none")}</p>}
      {GROUPS.map((group) => {
        const items = visible.filter((item) => item.group === group);
        if (items.length === 0) return null;
        return (
          <section key={group}>
            <h2>{t(`extras.group.${group}`)}</h2>
            <ul className="extras-grid">
              {items.map((item) => (
                <Extra key={item.id} item={item} act={(action) => extra(item.id, action)} />
              ))}
            </ul>
          </section>
        );
      })}
      </div>
    </div>
  );
}
