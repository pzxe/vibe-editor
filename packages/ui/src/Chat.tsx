// The main screen: the chat, and the Tools view beside it that starts requests in the chat.
//
// What appears here: the person's messages, Claude's replies, one line for each change Claude
// made (with Undo), and a question when a change needs their yes. How Claude gets there (which
// tools, in what order) is deliberately not shown.
// The interface never keeps the API key: it is typed here, handed to the bridge, and cleared.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ClipboardEvent, DragEvent, FormEvent, KeyboardEvent, ReactNode } from "react";
import { MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES } from "@vibe/protocol";
import type { Attachment, ChatItem, EngineInfo, EngineStatus } from "@vibe/protocol";
import { assetPreview, attachmentPreview, graphicPreview, exportPreview, showExport, transcriptText, uploadAttachment } from "./bridge.ts";
import type { BridgeConnection, TranscriptText } from "./bridge.ts";
import { LanguagePicker, Settings } from "./Settings.tsx";
import { About } from "./About.tsx";
import { Icon } from "./Icon.tsx";
import type { IconName } from "./Icon.tsx";
import { Extras } from "./Extras.tsx";
import { Tools } from "./Tools.tsx";
import type { MessageKey } from "./i18n/en.ts";
import { useI18n } from "./i18n/react.tsx";

const activeEngine = (status: EngineStatus | null): EngineInfo | null => status?.engines.find((engine) => engine.id === status.active) ?? null;
const modelLabel = (engine: EngineInfo) => (engine.models.find((model) => model.id === engine.model)?.label ?? engine.model).replace(/^Claude /, "");
const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} kB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

// ---------- reply text ----------

/** Bold and inline code, as elements. Model output is never inserted as HTML. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, index) => {
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) return <code key={index}>{part.slice(1, -1)}</code>;
    return part;
  });
}

/** Text to take elsewhere, line by line as it is, with a button that copies it. */
function CopyBlock({ text }: { text: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <div className="copy-block">
      <pre dir="auto">{text}</pre>
      <button className="link" type="button" onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => {})}>
        {t(copied ? "reply.copied" : "reply.copy")}
      </button>
    </div>
  );
}

/** Paragraphs, simple lists and blocks to copy. Enough for short replies; anything else shows as plain text. */
function ReplyText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length > 0) blocks.push(<p key={blocks.length} dir="auto">{inline(paragraph.join(" "))}</p>);
    paragraph = [];
    if (list) {
      const items = list.items.map((item, index) => <li key={index} dir="auto">{inline(item)}</li>);
      blocks.push(list.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>);
    }
    list = null;
  };
  let block: string[] | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("```")) {
      if (block) blocks.push(<CopyBlock key={blocks.length} text={block.join("\n")} />);
      else flush();
      block = block ? null : [];
      continue;
    }
    if (block) {
      block.push(raw.trimEnd());
      continue;
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (line === "") flush();
    else if (bullet || numbered) {
      const ordered = !bullet;
      if (paragraph.length > 0 || (list && list.ordered !== ordered)) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]!);
    } else if (heading) {
      flush();
      blocks.push(
        <p key={blocks.length} dir="auto">
          <strong>{heading[1]}</strong>
        </p>,
      );
    } else {
      if (list) flush();
      paragraph.push(line);
    }
  }
  // still being written
  if (block) blocks.push(<CopyBlock key={blocks.length} text={block.join("\n")} />);
  flush();
  return <div className="reply">{blocks}</div>;
}

// ---------- attachments ----------

const kindIcon = (kind: Attachment["kind"]): IconName => (kind === "video" ? "film" : kind === "audio" ? "wave" : "file");

/** A picture the bridge holds, or one still on this computer waiting to be sent. */
function Thumb({ token, attachment, local }: { token: string; attachment: Pick<Attachment, "id" | "kind" | "name"> | null; local?: string | null }) {
  const [url, setUrl] = useState<string | null>(local ?? null);
  const id = attachment?.kind === "image" && attachment.id ? attachment.id : null;
  useEffect(() => {
    if (local || !id) return;
    let live = true;
    void attachmentPreview(token, id).then((next) => live && setUrl(next));
    return () => {
      live = false;
    };
  }, [token, id, local]);
  if (url) return <img className="thumb" src={url} alt="" />;
  return (
    <span className="thumb thumb-icon">
      <Icon name={kindIcon(attachment?.kind ?? "other")} />
    </span>
  );
}

function SentAttachments({ token, attachments }: { token: string; attachments: Attachment[] }) {
  if (attachments.length === 0) return null;
  return (
    <div className="sent-files">
      {attachments.map((attachment) => (
        <div className="file" key={attachment.id} title={attachment.name}>
          <Thumb token={token} attachment={attachment} />
          <span className="file-text">
            <span className="file-name" dir="auto">{attachment.name}</span>
            <span className="file-meta"><bdi dir="ltr">{fileSize(attachment.size)}</bdi></span>
          </span>
        </div>
      ))}
    </div>
  );
}

interface Pending {
  key: string;
  name: string;
  size: number;
  /** a local address for a picture's preview, before and after upload */
  local: string | null;
  kind: Attachment["kind"];
  progress: number;
  attachment: Attachment | null;
  error: string | null;
  cancel: () => void;
}

// ---------- conversation items ----------

function EditLine({ item, connection }: { item: Extract<ChatItem, { kind: "edit" }>; connection: BridgeConnection }) {
  const { t, tb } = useI18n();
  const [asking, setAsking] = useState(false);
  const text = item.status === "applied" ? null : t(`edit.${item.status}`, { applied: item.applied, total: item.total });
  return (
    <div className={`edit edit-${item.status}`}>
      <span className="edit-mark">
        <Icon name={item.status === "applied" ? "check" : item.status === "undone" ? "undo" : "alert"} />
      </span>
      <span className="edit-title">
        <bdi>{tb(item.title)}</bdi>
        {text && <span className="edit-state"> · {text}</span>}
      </span>
      {item.undo === "step" && (
        <button className="link" type="button" onClick={() => connection.undo(item.recordId)}>
          {t("edit.undo")}
        </button>
      )}
      {item.undo === "checkpoint" && !asking && (
        <button className="link" type="button" onClick={() => setAsking(true)}>
          {t("edit.restore")}
        </button>
      )}
      {item.undo === "checkpoint" && asking && (
        <span className="edit-ask">
          {t("edit.restoreHelp")}
          <button
            className="link link-bad"
            type="button"
            onClick={() => {
              setAsking(false);
              connection.undo(item.recordId);
            }}
          >
            {t("edit.restore")}
          </button>
          <button className="link" type="button" onClick={() => setAsking(false)}>
            {t("edit.keep")}
          </button>
        </span>
      )}
    </div>
  );
}

/** A graphic Claude made: a small looping preview over a grid that stands for transparency. */
type Tile = Extract<ChatItem, { kind: "assets" }>["items"][number];

const clock = (seconds: number, t: (key: MessageKey, values: { n: number }) => string) => (seconds < 60 ? t("unit.seconds", { n: Math.round(seconds * 10) / 10 }) : `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`);

let nowPlaying: HTMLAudioElement | null = null;

function AssetTile({ tile, token }: { tile: Tile; token: string }) {
  const { t } = useI18n();
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const licence = tile.licence === "Unknown" ? t("asset.unknownLicence") : tile.licence;
  // Pictures load when the tile appears. A sound is fetched only when the person asks to hear it.
  useEffect(() => {
    if (tile.media !== "image") return;
    let live = true;
    void assetPreview(token, tile.ref).then((next) => live && setUrl(next));
    return () => {
      live = false;
    };
  }, [token, tile.ref, tile.media]);
  useEffect(() => () => audio.current?.pause(), []);
  const toggle = async () => {
    if (loading) return;
    if (playing) return void audio.current?.pause();
    setLoading(true);
    const src = url ?? (await assetPreview(token, tile.ref));
    setLoading(false);
    setUrl(src);
    if (!src) return;
    const player = audio.current ?? new Audio();
    audio.current = player;
    if (player.src !== src) player.src = src;
    player.onended = player.onpause = () => setPlaying(false);
    player.currentTime = 0;
    // one sound at a time across all the tiles
    if (nowPlaying && nowPlaying !== player) nowPlaying.pause();
    nowPlaying = player;
    void player.play().then(() => setPlaying(true), () => setPlaying(false));
  };
  return (
    <div className="asset">
      <div className="asset-face">
        {tile.media === "image" ? (
          url ? <img src={url} alt={tile.title} /> : <span className="asset-wait">{url === null ? t("asset.noPreview") : "…"}</span>
        ) : tile.media === "audio" ? (
          <button type="button" className="asset-play" onClick={() => void toggle()} aria-label={t(playing ? "asset.stop" : "asset.play", { title: tile.title })} disabled={url === null}>
            {url === null ? t("asset.noPreview") : loading ? "…" : playing ? "■" : "▶"}
          </button>
        ) : (
          <span className="asset-wait">{t("asset.video")}</span>
        )}
        {tile.inLibrary && <span className="asset-kept">{t("asset.inLibrary")}</span>}
      </div>
      <div className="asset-title" title={tile.title} dir="auto">{tile.title}</div>
      <div className="asset-meta" title={[tile.by, licence].filter(Boolean).join(" · ")}>
        {[tile.seconds !== undefined ? clock(tile.seconds, t) : null, tile.by || null].filter(Boolean).join(" · ") || "\u00a0"}
      </div>
      <div className={`asset-licence${tile.needsCredit ? " credit" : ""}`}>{licence}{tile.needsCredit ? ` · ${t("asset.credit")}` : ""}</div>
    </div>
  );
}

function AssetsCard({ item, token }: { item: Extract<ChatItem, { kind: "assets" }>; token: string }) {
  return (
    <div className="assets">
      <div className="assets-title" dir="auto">{item.title}</div>
      <div className="assets-grid">
        {item.items.map((tile) => (
          <AssetTile key={tile.ref} tile={tile} token={token} />
        ))}
      </div>
    </div>
  );
}

function GraphicCard({ item, token }: { item: Extract<ChatItem, { kind: "graphic" }>; token: string }) {
  const { t } = useI18n();
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void graphicPreview(token, item.graphicId).then((next) => live && setUrl(next));
    return () => {
      live = false;
    };
  }, [token, item.graphicId]);
  const seconds = Math.round(item.durationSeconds * 10) / 10;
  return (
    <div className="graphic">
      <div className="graphic-frame" style={{ aspectRatio: `${item.width} / ${item.height}` }}>
        {url ? <video src={url} autoPlay loop muted playsInline controls aria-label={t("graphic.preview", { title: item.title })} /> : <span className="graphic-wait">{t(url === null ? "graphic.gone" : "graphic.loading")}</span>}
      </div>
      <div className="graphic-caption">
        <span className="graphic-title" dir="auto">{item.title}</span>
        <span className="graphic-meta">
          {t("unit.seconds", { n: seconds })} · <bdi dir="ltr">{item.width}×{item.height}</bdi> · {t("graphic.transparent")}
        </span>
      </div>
    </div>
  );
}

const timeOf = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** What was heard, line by line. The person corrects a line and saves; nothing on the timeline changes. */
function TranscriptCard({ item, token }: { item: Extract<ChatItem, { kind: "transcript" }>; token: string }) {
  const { t } = useI18n();
  const [read, setRead] = useState<TranscriptText | null | undefined>(undefined);
  /** changed lines, by their place in the list */
  const [changed, setChanged] = useState<Record<number, string>>({});
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed" | "asking">("idle");
  useEffect(() => {
    let live = true;
    transcriptText(token, item.ref).then((next) => live && setRead(next), () => live && setRead(null));
    return () => {
      live = false;
    };
  }, [token, item.ref]);
  const send = async (change: Parameters<typeof transcriptText>[2]) => {
    setState("saving");
    try {
      setRead(await transcriptText(token, item.ref, change));
      setChanged({});
      setState("saved");
    } catch {
      setState("failed");
    }
  };
  const edits = read ? Object.entries(changed).flatMap(([index, text]) => (read.lines[Number(index)]!.text === text ? [] : [{ from: read.lines[Number(index)]!.from, to: read.lines[Number(index)]!.to, text }])) : [];
  return (
    <div className="transcript">
      <div className="assets-title">{t("transcript.title", { name: item.title })}</div>
      {!read ? (
        <div className="transcript-help">{t(read === null ? "transcript.gone" : "transcript.loading")}</div>
      ) : (
        <>
          <div className="transcript-help">{t("transcript.help")}</div>
          <div className="transcript-lines">
            {read.lines.map((line, index) => (
              <label key={`${line.from}-${index}`} className="transcript-line">
                <span className="transcript-time" dir="ltr">{timeOf(line.at)}</span>
                <textarea
                  rows={1}
                  dir="auto"
                  lang={read.language}
                  maxLength={5000}
                  aria-label={t("transcript.line", { time: timeOf(line.at) })}
                  className={changed[index] !== undefined && changed[index] !== line.text ? "changed" : undefined}
                  value={changed[index] ?? line.text}
                  disabled={state === "saving"}
                  onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && event.preventDefault()}
                  onChange={(event) => {
                    setState("idle");
                    setChanged((all) => ({ ...all, [index]: event.target.value.replace(/\n/g, " ") }));
                  }}
                />
              </label>
            ))}
          </div>
          <div className="transcript-actions">
            <button className="button button-primary" type="button" disabled={edits.length === 0 || state === "saving"} onClick={() => void send({ lines: edits })}>
              {t("transcript.save")}
            </button>
            {state === "saved" && <span role="status">{t("transcript.saved")}</span>}
            {state === "failed" && <span role="alert" className="bad">{t("transcript.failed")}</span>}
            {read.corrected && state !== "asking" && (
              <button className="link" type="button" disabled={state === "saving"} onClick={() => setState("asking")}>
                {t("transcript.reset")}
              </button>
            )}
            {state === "asking" && (
              <span className="edit-ask">
                {t("transcript.resetHelp")}
                <button className="link link-bad" type="button" onClick={() => void send({ reset: true })}>
                  {t("transcript.reset")}
                </button>
                <button className="link" type="button" onClick={() => setState("idle")}>
                  {t("edit.keep")}
                </button>
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** Larger than this, a file is not loaded into the panel by itself. */
const PREVIEW_AT_ONCE = 60 * 1024 * 1024;
/** Kinds the browser inside Premiere can show. */
const PLAYS = /\.(mp4|webm|mov|mp3|wav|m4a|ogg|flac|png|jpg|gif)$/i;

/** A file Vibe Editor made, with a look at it when it is a picture, a video or a sound. */
function FileLine({ item, token }: { item: Extract<ChatItem, { kind: "file" }>; token: string }) {
  const { t } = useI18n();
  const [gone, setGone] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const shows = (item.media === "image" || item.media === "video" || item.media === "audio") && PLAYS.test(item.name) && (item.size ?? 0) <= PREVIEW_AT_ONCE;
  useEffect(() => {
    if (!shows) return;
    let live = true;
    let made: string | null = null;
    void exportPreview(token, item.name).then((next) => {
      made = next;
      if (!live) return void (next && URL.revokeObjectURL(next));
      setUrl(next);
      setGone(next === null);
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [token, item.name, shows]);
  return (
    <div className="edit edit-applied">
      <span className="edit-mark">
        <Icon name={item.media === "video" ? "film" : item.media === "audio" ? "wave" : "file"} />
      </span>
      <span className="edit-title">
        <bdi>{item.name}</bdi>
        {item.size !== undefined && <span className="edit-state"> · <bdi dir="ltr">{fileSize(item.size)}</bdi></span>}
        {gone && <span className="edit-state"> · {t("file.gone")}</span>}
      </span>
      <button className="link" type="button" onClick={() => void showExport(token, item.name).then((ok) => setGone(!ok))}>
        {t("file.show")}
      </button>
      {url && !gone && (
        <div className="file-look">
          {item.media === "image" && <img src={url} alt={item.name} />}
          {/* ProRes and some other kinds do not play in a browser: then only the line above stays. */}
          {item.media === "video" && <video src={url} controls preload="metadata" onError={() => setUrl(null)} />}
          {item.media === "audio" && <audio src={url} controls preload="metadata" onError={() => setUrl(null)} />}
        </div>
      )}
    </div>
  );
}

/** Questions from Claude, each with ready answers and room for the person's own. */
function QuestionsCard({ item, connection }: { item: Extract<ChatItem, { kind: "questions" }>; connection: BridgeConnection }) {
  const { t, tb } = useI18n();
  const [given, setGiven] = useState(() => item.questions.map(() => ({ chosen: item.fixed ? [0] : ([] as number[]), text: "" })));
  if (item.status === "passed") {
    return (
      <div className="confirm confirm-closed">
        <span className="confirm-outcome">{t("ask.passed")}</span>
      </div>
    );
  }
  // Answers to Claude are the person's next message, right below; a tool's own questions need no more than their result.
  if (item.status !== "waiting") return null;
  const change = (q: number, next: Partial<{ chosen: number[]; text: string }>) => setGiven((all) => all.map((one, i) => (i === q ? { ...one, ...next } : one)));
  const busy = connection.chat.busy;
  const ready = item.fixed ? given.every((one) => one.chosen.length > 0) : given.some((one) => one.chosen.length > 0 || one.text.trim() !== "");
  return (
    <form
      className="confirm"
      aria-label={t(item.fixed ? "ask.choose" : "ask.title")}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !busy) connection.answer(item.id, given);
      }}
    >
      <div className="confirm-title">{t(item.fixed ? "ask.choose" : "ask.title")}</div>
      {item.questions.map((question, q) => {
        const { chosen, text } = given[q]!;
        return (
          <fieldset className="ask" key={q}>
            <legend dir={item.fixed ? undefined : "auto"}>{tb(question.question)}</legend>
            {question.several && <p className="confirm-note">{t("ask.several")}</p>}
            <div className="ask-options">
              {question.options.map((option, n) => {
                const on = chosen.includes(n);
                return (
                  <button
                    key={n}
                    type="button"
                    dir={item.fixed ? undefined : "auto"}
                    className={on ? "ask-option ask-on" : "ask-option"}
                    aria-pressed={on}
                    onClick={() => change(q, { chosen: on ? chosen.filter((one) => one !== n) : question.several ? [...chosen, n] : [n] })}
                  >
                    {tb(option.label)}
                    {option.detail && <span className="toggle-detail">{tb(option.detail)}</span>}
                  </button>
                );
              })}
            </div>
            {!item.fixed && <input className="ask-own" type="text" dir="auto" maxLength={1000} value={text} placeholder={t("ask.own")} aria-label={`${question.question} ${t("ask.own")}`} onChange={(event) => change(q, { text: event.target.value })} />}
          </fieldset>
        );
      })}
      <div className="confirm-actions">
        <button className="button button-primary" type="submit" disabled={!ready || busy}>
          {t(item.fixed ? "ask.go" : "ask.send")}
        </button>
        {!item.fixed && (
          <button className="button" type="button" disabled={busy} onClick={() => connection.sendChat(t("ask.decide"), [])}>
            {t("ask.decide")}
          </button>
        )}
      </div>
    </form>
  );
}

function ConfirmCard({ item, connection }: { item: Extract<ChatItem, { kind: "confirm" }>; connection: BridgeConnection }) {
  const { t, tb } = useI18n();
  const [sent, setSent] = useState(false);
  const waiting = item.status === "waiting";
  const outcome = item.status === "waiting" ? null : t(`confirm.${item.status}`);
  const answer = (approve: boolean) => {
    setSent(true);
    connection.confirm(item.planId, item.revision, approve);
  };
  useEffect(() => setSent(false), [item.status, item.revision]);
  return (
    <div className={waiting ? "confirm" : "confirm confirm-closed"} role={waiting ? "group" : undefined} aria-label={waiting ? t("confirm.label") : undefined}>
      <div className="confirm-title">{waiting ? t("confirm.title") : <bdi>{item.title}</bdi>}</div>
      {waiting && (
        <ul className="confirm-steps">
          {item.steps.map((step, index) => (
            <li key={index} title={step.description}>
              {tb(step.description)}
              {step.destructive && <span className="tag tag-bad">{t("confirm.removes")}</span>}
            </li>
          ))}
        </ul>
      )}
      {waiting ? (
        <div className="confirm-actions">
          <button className="button button-primary" type="button" disabled={sent} onClick={() => answer(true)}>
            {t("confirm.yes")}
          </button>
          <button className="button" type="button" disabled={sent} onClick={() => answer(false)}>
            {t("confirm.no")}
          </button>
          {item.steps.some((step) => step.destructive) && <span className="confirm-note">{t("confirm.checkpoint")}</span>}
        </div>
      ) : (
        <div className="confirm-outcome">{outcome}</div>
      )}
    </div>
  );
}

function Item({ item, connection, token }: { item: ChatItem; connection: BridgeConnection; token: string }) {
  const { tb } = useI18n();
  switch (item.kind) {
    case "user":
      return (
        <div className="row row-user">
          <div className="bubble">
            <SentAttachments token={token} attachments={item.attachments} />
            {item.text && <div className="bubble-text" dir="auto">{item.text}</div>}
          </div>
        </div>
      );
    case "assistant":
      return (
        <div className="row row-claude">
          <ReplyText text={item.text} />
          {item.streaming && <span className="caret" aria-hidden="true" />}
        </div>
      );
    case "edit":
      return <EditLine item={item} connection={connection} />;
    case "confirm":
      return item.status === "applied" ? null : <ConfirmCard item={item} connection={connection} />;
    case "graphic":
      return <GraphicCard item={item} token={token} />;
    case "assets":
      return <AssetsCard item={item} token={token} />;
    case "transcript":
      return <TranscriptCard item={item} token={token} />;
    case "file":
      return <FileLine item={item} token={token} />;
    case "questions":
      return <QuestionsCard item={item} connection={connection} />;
    case "notice":
      return (
        <div className={item.level === "error" ? "notice notice-bad" : "notice"} role={item.level === "error" ? "alert" : "status"}>
          {tb(item.text)}
        </div>
      );
  }
}

// ---------- settings ----------

/** The small window under the Claude button: the language, which Claude answers, which model, and the API key. Everything else is on the Settings page. */
function EnginePopover({ connection, onClose }: { connection: BridgeConnection; onClose: () => void }) {
  const { t, tb } = useI18n();
  const status = connection.engine;
  const [key, setKey] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const busy = connection.chat.busy;
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => event.key === "Escape" && onClose();
    const onPress = (event: PointerEvent) => {
      const at = event.target as Element;
      if (!box.current?.contains(at) && !at.closest(".engine-button")) onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPress);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPress);
    };
  }, [onClose]);
  if (!status) return null;

  const saveKey = (event: FormEvent) => {
    event.preventDefault();
    if (key.trim() === "") return;
    connection.setApiKey(key);
    setKey(""); // the key is not kept here
  };

  return (
    <div className="sheet" role="dialog" aria-label={t("settings.engine")} ref={box}>
      <h2>{t("settings.language")}</h2>
      <LanguagePicker />

      <h2>{t("settings.engine")}</h2>
      <div className="engines">
        {status.engines.map((engine) => {
          const active = engine.id === status.active;
          return (
            <label key={engine.id} className={active ? "engine engine-active" : "engine"}>
              <input type="radio" name="engine" aria-label={engine.label} checked={active} disabled={busy} onChange={() => connection.setEngine(engine.id)} />
              <span className="engine-body">
                <span className="engine-name">
                  {engine.label}
                  {!engine.available && <span className="tag tag-warn">{t("settings.notReady")}</span>}
                </span>
                <span className="engine-detail">{tb(engine.available ? engine.detail : (engine.reason ?? ""))}</span>
                {engine.canSignIn && (
                  <button className="button" type="button" onClick={() => connection.signIn(engine.id)}>
                    {t("settings.signIn")}
                  </button>
                )}
                {active && (
                  <select aria-label={t("settings.model", { engine: engine.label })} value={engine.model} disabled={busy} onChange={(event) => connection.setEngine(engine.id, event.target.value)}>
                    {engine.models.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.label}
                      </option>
                    ))}
                  </select>
                )}
              </span>
            </label>
          );
        })}
      </div>

      <h2>{t("settings.key")}</h2>
      {status.apiKey.source === "stored" ? (
        <div className="key-row">
          <span>{t("settings.keySaved", { hint: status.apiKey.hint ?? "" })}</span>
          <button className="link link-bad" type="button" onClick={connection.clearApiKey}>
            {t("settings.keyRemove")}
          </button>
        </div>
      ) : (
        <form className="key-form" onSubmit={saveKey}>
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={status.apiKey.source === "environment" ? t("settings.keyEnvironment") : t("settings.keyPaste")}
            aria-label={t("settings.key")}
            dir={key === "" ? undefined : "ltr"}
            value={key}
            onChange={(event) => setKey(event.target.value)}
          />
          <button className="button" type="submit" disabled={key.trim() === ""}>
            {t("settings.keySave")}
          </button>
        </form>
      )}
    </div>
  );
}

const SUGGESTIONS: MessageKey[] = ["suggest.timeline", "suggest.markers", "suggest.attachment"];

type View = "chat" | "tools" | "plugins" | "settings" | "about";
/** The tabs. "tools" still works and is left out on purpose: everything is asked for in the chat. Naming it here shows it again. */
const SHOWN_VIEWS: readonly View[] = ["chat", "plugins", "settings", "about"];

export function Chat({ connection, token }: { connection: BridgeConnection; token: string }) {
  const { t, tb, language } = useI18n();
  const { chat, engine: status } = connection;
  const engine = activeEngine(status);
  const online = connection.status === "online";
  const executor = connection.state?.executor ?? null;
  const ready = online && engine?.available === true;

  const [text, setText] = useState("");
  const [pending, setPending] = useState<Pending[]>([]);
  const [picking, setPicking] = useState(false);
  const closePicker = useCallback(() => setPicking(false), []);
  const [view, setView] = useState<View>("chat");
  const [dragging, setDragging] = useState(false);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const stick = useRef(true);
  const dragDepth = useRef(0);

  // Follow the conversation while the person is at the bottom of it; leave them alone when they scrolled up.
  const growth = chat.items.reduce((n, item) => n + (item.kind === "assistant" ? item.text.length : 1), 0);
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [chat.items.length, growth, chat.busy, chat.activity, view]);

  // Resizing the panel re-wraps the text; stay at the bottom if that is where the person was.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  useEffect(() => {
    if (!fileProblem) return;
    const timer = setTimeout(() => setFileProblem(null), 6000);
    return () => clearTimeout(timer);
  }, [fileProblem]);

  const pendingCount = useRef(0);
  pendingCount.current = pending.length;

  const addFiles = useCallback(
    (files: File[]) => {
      const room = MAX_ATTACHMENTS - pendingCount.current;
      if (files.length > room) setFileProblem(t("files.tooMany", { max: MAX_ATTACHMENTS }));
      const added = files.slice(0, Math.max(0, room)).flatMap((file): Pending[] => {
        if (file.size > MAX_ATTACHMENT_BYTES) {
          setFileProblem(t("files.tooLarge", { name: file.name, size: Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024)) }));
          return [];
        }
        const key = crypto.randomUUID();
        const update = (change: Partial<Pending>) => setPending((list) => list.map((p) => (p.key === key ? { ...p, ...change } : p)));
        const upload = uploadAttachment(token, file, (progress) => update({ progress }));
        upload.done.then(
          (attachment) => update({ attachment, progress: 1, kind: attachment.kind }),
          (error: Error) => update({ error: error.message }),
        );
        const image = file.type.startsWith("image/") && file.type !== "image/svg+xml";
        const kind: Attachment["kind"] = image ? "image" : file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "other";
        return [{ key, name: file.name, size: file.size, local: image ? URL.createObjectURL(file) : null, kind, progress: 0, attachment: null, error: null, cancel: upload.cancel }];
      });
      if (added.length > 0) setPending((current) => [...current, ...added]);
    },
    [token, t],
  );

  const removePending = (key: string) => {
    const gone = pending.find((p) => p.key === key);
    if (gone && !gone.attachment && !gone.error) gone.cancel();
    setPending((current) => current.filter((p) => p.key !== key));
  };

  const uploading = pending.some((p) => !p.attachment && !p.error);
  const sendable = pending.filter((p) => p.attachment);
  const canSend = ready && !chat.busy && !uploading && (text.trim() !== "" || sendable.length > 0);

  const send = () => {
    if (!canSend) return;
    connection.sendChat(
      text.trim(),
      sendable.map((p) => p.attachment!.id),
    );
    setText("");
    setPending([]);
    stick.current = true;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  };

  const onPaste = (event: ClipboardEvent) => {
    const files = [...event.clipboardData.files];
    if (files.length === 0) return;
    event.preventDefault();
    addFiles(files);
  };

  const hasFiles = (event: DragEvent) => [...event.dataTransfer.types].includes("Files");
  const drag = {
    onDragEnter: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDragging(true);
    },
    onDragOver: (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    },
    onDragLeave: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    },
    onDrop: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (online && (view === "chat" || view === "tools")) addFiles([...event.dataTransfer.files]);
    },
  };

  const place = !online
    ? { tone: "bad", label: t("place.reconnecting") }
    : !executor
      ? { tone: "idle", label: t("place.none") }
      : executor.capabilities.simulated
        ? { tone: "warn", label: t("place.simulated") }
        : { tone: "ok", label: `Premiere ${executor.host.version}` };

  const streaming = chat.items.some((item) => item.kind === "assistant" && item.streaming);
  const blocked = !online ? t("chat.waitingBridge") : !engine ? t("place.reconnecting") : !engine.available ? (engine.reason ? tb(engine.reason) : t("chat.engineNotReady", { engine: engine.label })) : null;
  const toast = connection.notice ? tb(connection.notice) : fileProblem;
  const asked = chat.items.some((item) => item.kind === "confirm" && item.status === "waiting");

  return (
    <div className="app" {...drag}>
      <header className="bar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">Vibe Editor</span>
        </div>
        <span className={`place place-${place.tone}`} title={executor?.capabilities.simulated ? t("place.simulatedHelp") : undefined}>
          <span className="dot" aria-hidden="true" />
          {place.label}
        </span>
        <span className="bar-space" />
        <button className="engine-button" type="button" onClick={() => setPicking((open) => !open)} aria-haspopup="dialog" aria-expanded={picking} title={t("settings.engine")}>
          <span className={engine?.available ? "dot dot-ok" : "dot dot-warn"} aria-hidden="true" />
          {engine ? (
            <>
              <span className="engine-button-name">{engine.label}</span>
              <span className="engine-button-model">{modelLabel(engine)}</span>
            </>
          ) : (
            t("bar.engine")
          )}
          <Icon name="chevron" />
        </button>
        <button className="icon-button" type="button" onClick={connection.clearChat} disabled={chat.busy || chat.items.length === 0} aria-label={t("bar.newChat")} title={t("bar.newChat")}>
          <Icon name="compose" />
        </button>
      </header>

      <nav className="views">
        {SHOWN_VIEWS.map((name) => (
          <button key={name} className="view" type="button" aria-current={view === name ? "page" : undefined} onClick={() => setView(name)}>
            {t(name === "settings" ? "settings.title" : `view.${name}`)}
            {name === "chat" && view !== "chat" && (chat.busy || asked) && <span className={asked ? "dot dot-warn" : "dot dot-busy"} aria-hidden="true" />}
          </button>
        ))}
      </nav>

      {picking && <EnginePopover connection={connection} onClose={closePicker} />}

      {view === "settings" && <Settings connection={connection} />}

      {view === "tools" && (
        <Tools tools={connection.tools} workflows={status?.workflows ?? []} chat={chat} online={online} problem={toast} onPress={(id) => connection.press(id, language.code)} onStop={connection.cancelChat}>
          {chat.items.filter((item) => chat.press?.items.includes(item.id)).map((item) => (
            <Item key={item.id} item={item} connection={connection} token={token} />
          ))}
        </Tools>
      )}

      {view === "plugins" && <Extras connection={connection} />}

      {view === "about" && <About token={token} />}

      {/* kept, not removed, while the Tools view is open: the reply goes on and the typed text stays */}
      <div
        className="scroll"
        hidden={view !== "chat"}
        ref={scroller}
        onScroll={(event) => {
          const el = event.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        <div className="column">
          {chat.items.length === 0 ? (
            <div className="empty">
              <span className="brand-mark brand-mark-large" aria-hidden="true" />
              <h1>{t("empty.title")}</h1>
              <p className="muted">{t("empty.help")}</p>
              {ready && (
                <div className="suggestions">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      className="suggestion"
                      type="button"
                      onClick={() => {
                        setText(t(suggestion));
                        input.current?.focus();
                      }}
                    >
                      {t(suggestion)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            chat.items.map((item) => <Item key={item.id} item={item} connection={connection} token={token} />)
          )}
          {chat.busy && !streaming && (
            <div className="working" role="status">
              <span className="pulse" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              {tb(chat.activity ?? "Thinking")}
            </div>
          )}
        </div>
      </div>

      <div className="dock" hidden={view !== "chat"}>
        <div className="column">
          {toast && (
            <div className="toast toast-bad" role="alert">
              {toast}
            </div>
          )}
          {!toast && connection.info && (
            <div className="toast" role="status">
              {tb(connection.info)}
            </div>
          )}
          {online && engine && !engine.available && (
            <div className="blocked">
              <span>{blocked}</span>
              <button className="button" type="button" onClick={() => setPicking(true)}>
                {t("settings.engine")}
              </button>
            </div>
          )}
          <form
            className={ready ? "composer" : "composer composer-off"}
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            {pending.length > 0 && (
              <div className="pending">
                {pending.map((p) => (
                  <div key={p.key} className={p.error ? "file file-bad" : "file"} title={p.error ? tb(p.error) : p.name}>
                    <Thumb token={token} attachment={p.attachment ?? { id: "", kind: p.kind, name: p.name }} local={p.local} />
                    <span className="file-text">
                      <span className="file-name" dir="auto">{p.name}</span>
                      <span className="file-meta">{p.error ? tb(p.error) : p.attachment ? <bdi dir="ltr">{fileSize(p.size)}</bdi> : t("files.uploading", { percent: Math.round(p.progress * 100) })}</span>
                    </span>
                    <button className="file-remove" type="button" onClick={() => removePending(p.key)} aria-label={t("files.remove", { name: p.name })}>
                      <Icon name="close" />
                    </button>
                    {!p.attachment && !p.error && <span className="file-progress" style={{ width: `${Math.round(p.progress * 100)}%` }} />}
                  </div>
                ))}
              </div>
            )}
            <div className="composer-row">
              <button className="icon-button" type="button" onClick={() => picker.current?.click()} disabled={!online} aria-label={t("files.attach")} title={t("files.attach")}>
                <Icon name="plus" />
              </button>
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                onChange={(event) => {
                  addFiles([...(event.target.files ?? [])]);
                  event.target.value = "";
                }}
              />
              <textarea
                ref={input}
                rows={1}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
                placeholder={t(blocked ? "chat.notReady" : "chat.ask")}
                disabled={!ready}
                maxLength={20000}
                aria-label={t("chat.message")}
                dir={text === "" ? undefined : "auto"}
              />
              {chat.busy ? (
                <button className="round round-stop" type="button" onClick={connection.cancelChat} aria-label={t("chat.stop")} title={t("chat.stop")}>
                  <Icon name="stop" />
                </button>
              ) : (
                <button className="round" type="submit" disabled={!canSend} aria-label={t("chat.send")} title={t(uploading ? "chat.waitingUpload" : "chat.send")}>
                  <Icon name="send" />
                </button>
              )}
            </div>
          </form>
        </div>
      </div>

      {dragging && ready && view === "chat" && (
        <div className="drop" aria-hidden="true">
          <div className="drop-card">{t("files.drop")}</div>
        </div>
      )}
    </div>
  );
}
