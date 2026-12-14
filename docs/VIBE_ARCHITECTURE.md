# Vibe Editor — Architecture

## 1. Shape of the system

A UXP panel cannot spawn processes, host a server, use Node modules, or hold secrets safely. Everything heavy therefore lives in a local companion service, and the panel is a thin, trusted executor inside Premiere.

```
┌──────────────────────── Adobe Premiere Pro 2026 ────────────────────────┐
│  Vibe Editor UXP plugin (manifest v5, TypeScript)                       │
│  ┌───────────────────────────┐   ┌────────────────────────────────────┐ │
│  │ Host layer (UXP JS)       │   │ UI (React) inside <webview>        │ │
│  │ • Premiere Executor       │   │ Chat · Plan/Preview · Mini Timeline│ │
│  │   (the only code touching │   │ History · Assets · Tools · Context │ │
│  │   the premierepro API)    │   │ Settings                           │ │
│  │ • Timeline watcher        │   └───────────────┬────────────────────┘ │
│  │ • Offline/launch screen   │                   │                      │
│  └─────────────┬─────────────┘                   │                      │
└────────────────┼─────────────────────────────────┼──────────────────────┘
        WebSocket (executor channel)       HTTP + WebSocket (UI channel)
                 │         127.0.0.1 only, paired token      │
┌────────────────▼─────────────────────────────────▼──────────────────────┐
│  Vibe Bridge (Node.js, TypeScript) — one local process                  │
│  Session/Auth · Tool Registry · Plan & Approval Engine · Execution      │
│  Engine · Activity History (SQLite) · Asset Manager · Context Store     │
│  Engine adapters:  [Claude Code, its own CLI]   [Claude API]            │
│  MCP server (localhost HTTP + stdio shim)                               │
└───────┬───────────────────────┬──────────────────────┬──────────────────┘
        │                       │                      │
┌───────▼────────┐   ┌──────────▼─────────┐   ┌────────▼─────────────────┐
│ Analysis worker│   │ Graphics renderer  │   │ External Claude clients  │
│ (Python + GPU) │   │ (headless Chromium │   │ (your own Claude Code /  │
│ speech, scenes,│   │  + FFmpeg → alpha  │   │  Claude Desktop, via MCP)│
│ audio events,  │   │  video)            │   └──────────────────────────┘
│ frame sampling │   └────────────────────┘
└────────────────┘
```

Premiere stays the only application where editing happens. The analysis worker and renderer are background services that read media and produce files; they have no editing UI and are never shown to the user as apps.

## 2. Components

### 2.1 UXP plugin — `packages/panel`

*The same package holds a second panel, made with CEP (D125–D128): `cep/` is the part Premiere loads (a relay page and `host.jsx`), `src/cep-page.ts` is served by the bridge as `/ui/premiere.html`, and `src/cep-adapter.ts` is its `PremiereAdapter`.*

- **Premiere Executor.** A small set of typed, validated primitives (`sequence.read`, `clip.insert`, `clip.trim`, `effect.add`, `keyframe.set`, `frame.export`, …). It performs all async reads first, then runs the synchronous `lockedAccess` + `executeTransaction` block, then reads back the result for verification. It only runs operations that arrive from the bridge carrying a valid approved-plan reference (or are read-only).
- **Capability probe.** At startup it reports the Premiere version and feature probes (for example whether `createRazorTrackAction` exists). Tools declare the capabilities they need; unavailable tools are hidden rather than failing later. Moving to Premiere 27.x enables more tools with no code change.
- **Timeline watcher.** Subscribes to sequence and track events, polls the playhead while the panel is visible, and pushes versioned snapshots to the bridge.
- **Offline screen.** Native UXP UI shown when the bridge is unreachable, with a "Start bridge" button (`shell.openPath` on a launcher file).

### 2.2 UI — `packages/ui`

A React app rendered in a `<webview>`, served by the bridge at `http://127.0.0.1:<port>/ui`. This gives a full browser engine for the mini timeline, media previews and animation, which native UXP HTML cannot do reliably on Windows. Media previews are streamed by the bridge with range requests.

Fallback if the Phase 0 spike shows the webview cannot load from localhost: bundle the UI in the plugin (`plugin:/`) and relay all traffic through the host layer with `postMessage`. The UI talks to a transport interface, so only the transport changes.

### 2.3 Vibe Bridge — `packages/bridge`

| Module | Responsibility |
|---|---|
| Session/Auth | local key, tokens, Origin/Host checks, per-channel permissions |
| Tool Registry | all tools with schema, category, risk class, required capabilities, executor location; workflow packs (text only) are loaded beside it, see `VIBE_SECURITY.md` §10 |
| Plan & Approval Engine | turns proposed operations into a plan, holds it until the user decides, supports partial approval and edits |
| Execution Engine | checkpoints, ordered execution, verification, rollback data |
| Activity History | append-only SQLite log of every plan and operation |
| Context Store | cached project/sequence snapshots, transcripts, scene lists, event timelines, keyed by media file hash |
| Asset Manager | library index, metadata, licences, dedupe, downloads, import requests |
| Engine adapters | common `Engine` interface with two implementations |
| MCP server | exposes the same registry to external Claude clients |
| Job runner | starts and supervises the analysis worker and renderer |

### 2.4 Engine adapters

One interface, two implementations, switchable per conversation from the UI:

```ts
interface Engine {
  send(sessionId: string, input: { text: string; images?: ImageRef[] }): AsyncIterable<EngineEvent>;
  cancel(sessionId: string): void;
}
// EngineEvent: text_delta | tool_started | tool_result | plan_proposed | usage | done | error
```

- **Claude Code engine (Mode A, default).** Each reply starts the installed, unmodified `claude` program in print mode (`engines/claude-code.ts`). It is connected to an MCP server that lives only for that reply, on 127.0.0.1, on a random port, behind a random key (`engines/tool-server.ts`). Its own file, shell and web tools are off, as are all user, project and local settings. `engines/sign-in.ts` asks `claude auth status` which kind of sign-in is active; with anything but the person's plan the engine does not run.
- **Claude API engine (Mode B).** `@anthropic-ai/sdk`, manual streaming tool loop, prompt caching on tools and system prompt, tool search for the long tail of tools.
- **Context across a mode switch.** The bridge keeps its own canonical transcript (user text, assistant text, plan summaries). On switch, the new engine is seeded with that transcript as a summary. Native engine state (thinking blocks, Claude Code session files) does not transfer; the UI says so and always shows the active engine.

### 2.5 MCP server

`packages/bridge/src/mcp.ts`, as built in phase 13 (D105): a stdio program that the person's own Claude Code starts. It forwards to the running bridge over localhost HTTP with a key and has no abilities of its own. Ordinary edits are applied, checked and checkpointed as in the chat; anything that removes something waits for an answer in Vibe Editor's chat.

### 2.6 Analysis worker — `services/analysis`

Python process managed by the bridge (isolated environment via `uv`), using an NVIDIA graphics card where possible.

- **Speech:** two providers behind one interface — Premiere's own transcript (`Transcript` API) and local faster-whisper with word timestamps.
- **Audio events:** loudness, onsets, silence ranges, spectral novelty (FFmpeg + NumPy).
- **Scenes and motion:** FFmpeg scene scores and frame-difference energy.
- **Adaptive frame sampler:** a low base rate, raised around scene cuts, audio events, motion peaks and transcript segments relevant to the task; then task-directed refinement (see §4).
- **Region trackers:** small deterministic detectors, such as OCR on a fixed screen region to follow an on-screen number.

Frames are read from source media with FFmpeg and mapped to timeline time using each clip's in/out/start/speed. Composited frames (after effects and overlays) come from `exportSequenceFrame`.

### 2.7 Graphics renderer — creative generation

UXP cannot create text or shapes, so generated graphics reach the timeline in three ways, chosen per request:

| Route | What it is | Editable in Premiere afterwards | Use for |
|---|---|---|---|
| **A. Rendered overlay** | HTML/CSS/SVG/Canvas animation rendered frame-by-frame in headless Chromium, encoded by FFmpeg to video with alpha (ProRes 4444), imported and placed on an upper track | Position, scale, opacity, timing — not the content | Counters, HUDs, kinetic text, explainers, particle bursts, anything event-timed |
| **B. MOGRT template** | A `.mogrt` from the Vibe template library inserted with `insertMogrtFromPath` and parameterised | Yes, in Essential Graphics | Titles, lower thirds — limited on 26.5 until `MogrtText` (27.0) |
| **C. Native effects + keyframes** | Motion, Opacity, Transform, Crop, blur and similar, keyframed on existing clips | Yes, fully | Zooms, shakes, slides, fades, picture-in-picture |

A fourth route, a custom C++ effect, is deferred until a concrete need justifies installing Visual Studio and the Adobe SDKs.

Every Route A graphic is stored as a re-renderable **template + parameters**, so "make the counter bigger" re-renders and replaces the file instead of starting over.

## 3. The execution pipeline (enforced in the bridge and the executor, not in the prompt)

Tools are classified:

| Class | Examples | Rule |
|---|---|---|
| `read` | read sequence, list effects, export a preview frame to temp | runs immediately |
| `analyze` | transcribe, detect scenes, sample frames | runs immediately; local only |
| `generate` | render a graphic to the Vibe cache, search assets | runs immediately; touches only Vibe's own folders |
| `mutate` | insert, trim, add effect, import, create bin | **never callable directly by the model** |
| `destructive` | remove clips, ripple delete, delete items | `mutate` rules plus a mandatory checkpoint |

> **Revised by the chat-first redesign (D51–D53).** The model's only way to change the project is `timeline_edit({ title, snapshotVersion, operations[] })`. Non-destructive edits run at once under a standing *policy* approval; edits that remove something, and every edit in "ask" mode, wait for the person's answer on a card in the chat. Steps 2–4 below describe the original plan-review screen, which no longer exists; the confirmation card shows the step list instead. Sandbox preview (step 3) was never built.

The interface is a single chat. It shows the person's messages and attachments, Claude's replies, one line per applied change (with Undo or Restore), confirmation cards, and a working indicator. Tool calls are written to the log, not the chat.

The original flow:

1. **Propose.** The engine submits operations. The bridge validates each against its schema and the current timeline snapshot version.
2. **Present.** The UI shows the plan: each operation, affected clips/tracks/assets, a ghost overlay on the mini timeline, rendered graphics previews, and optional sandbox stills (step 3).
3. **Sandbox preview (optional, per plan).** The plan is applied to a *clone* of the sequence, frames are exported at key times, and the clone is kept or discarded. The real sequence is untouched.
4. **Decide.** Approve all, approve selected operations (dependencies are enforced), edit parameters, send back for revision, or reject.
5. **Checkpoint.** Before destructive plans the sequence is cloned into the `Vibe Editor/Checkpoints` bin. Optionally before every plan.
6. **Execute.** Each operation is one transaction with a readable undo label. If the timeline changed since approval, execution stops and asks for re-validation.
7. **Verify.** The executor re-reads affected items and compares them with the expected state. Mismatches are reported, never hidden.
8. **Record.** Everything goes to the Activity History.

Undo and rollback, honestly stated: Premiere's own undo (Ctrl+Z) reverses each operation, one entry per operation. The plugin cannot trigger undo itself, so "Undo" in Vibe executes computed inverse operations where an inverse exists, and "Rollback" reopens the checkpoint sequence. Operations with no inverse are labelled before approval.

## 4. Event-based editing architecture

A reusable model, not a per-game feature:

```
Goal            "plant 70 carrots"  → { quantity: 70, action: "plant", object: "carrot" }   (from transcript)
Event detector  finds occurrences of the action in a time range, with confidence
Event timeline  [{ t: 12.40s, type: "plant", confidence: 0.91, evidence: frame refs }, …]
Bindings        event timeline → animation parameters (counter value at each event, final burst at last event)
Plan            render graphic(s), place on track, add SFX, markers
```

Event detection is coarse-to-fine so cost stays bounded:

1. **Candidates from cheap signals:** audio onsets matching a repeated sound, motion spikes, a tracked on-screen region changing (for the example: the hotbar stack count decreasing, read by OCR).
2. **Verification by Claude vision** on small frame bursts around candidates, with the goal stated.
3. **Review.** The user sees the event list on the mini timeline and can add, remove or nudge events before any graphic is rendered.

Detection accuracy depends on the footage. Low-confidence events are flagged, and the system never claims a count it could not verify.

## 5. Data and storage

| Data | Location |
|---|---|
| Activity history, plans, conversations | `%LOCALAPPDATA%\VibeEditor\vibe.db` (SQLite) |
| Analysis cache (transcripts, scenes, frames) | `%LOCALAPPDATA%\VibeEditor\cache\<media-hash>\` |
| Asset library and generated graphics | user-chosen library folder; per-project `Vibe Editor` bin in Premiere |
| API key | DPAPI-protected, bridge only |
| Token | UXP `secureStorage` on the panel side |
| Logs | `%LOCALAPPDATA%\VibeEditor\logs\`, rotated, secrets redacted |

## 6. Folder structure

```
vibe-editor\
├─ docs\                         VIBE_*.md
├─ packages\
│  ├─ protocol\                  shared types and zod schemas: messages, tools, plans, snapshots
│  ├─ panel\                     UXP plugin: manifest.json, host layer, Premiere Executor, watcher
│  ├─ ui\                        React UI (chat, plan preview, mini timeline, history, assets, …)
│  ├─ bridge\                    Node service
│  │  └─ src\  auth\ registry\ plans\ execution\ history\ context\ assets\ engines\ mcp\ jobs\
│  ├─ renderer\                  headless-Chromium + FFmpeg graphics renderer and template runtime
│  └─ mcp-shim\                  stdio → localhost forwarder for Claude Desktop
├─ services\
│  └─ analysis\                  Python worker: speech, audio events, scenes, sampler, trackers
├─ tool-packs\                   built-in workflow packs (pack.json + instructions.md); your own go in the data folder
├─ templates\                    motion templates (HTML) and .mogrt files
├─ scripts\                      dev, build, package, install-bridge
├─ tests\                        cross-package integration and fixture projects
├─ package.json                  pnpm workspace root
└─ README.md
```

## 7. Technology choices

| Area | Choice | Why |
|---|---|---|
| Plugin | UXP manifest v5, TypeScript, `@adobe/premierepro` types, built with Vite | the supported platform; CEP is on a removal path |
| UI | React in `<webview>` | native UXP HTML lacks animation and has canvas bugs on Windows |
| Bridge | Node.js (v26 installed) + TypeScript, `ws`, built-in `node:sqlite` | Agent SDK and Anthropic SDK are first-class in TypeScript; no native compilation needed (no C++ compiler present) |
| Validation | zod schemas shared by panel, bridge, MCP and both engines | one definition per tool |
| Analysis | Python 3.13 via `uv`, faster-whisper, FFmpeg 9 (installed) | best local speech stack; GPU available |
| Rendering | Playwright Chromium + FFmpeg | deterministic frame capture with alpha; no extra licence |
| Dev loop | UXP Developer Tool + Claude Code | no VS Code anywhere |
