# Changelog

All notable changes to Vibe Editor are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org).

## [Unreleased]

## [0.3.0] - 2026-12-13

Tried in Premiere Pro 26.5.1 on 2026-12-14, all asked for in the chat: cutting clips and closing gaps, slow zooms, cross dissolves between two clips, real text with movement, finding and placing pictures and music, a new sequence, music fades, blur and brightness, looking at the picture, and an H.264 export. Much of the rest has run only on stand-ins for Premiere.

Known problem: a word given its own colour inside a text keeps the colour of the rest in Premiere. *Highlighted word* and *Filling line* captions rely on the same thing, so they will probably look plain.

### Added (real Premiere text)
- Titles, typography and styled captions are now Premiere's own text on the timeline. The words, font, size, colour, outline, shadow, background and place can be changed in Premiere, and the movement is ordinary keyframes. Arabic is written right to left with a font that has Arabic letters. It is made from the *Basic Title* template in the person's own Premiere, which is never shipped. CEP panel only.
- Claude can change a text it placed and keep the rest of its style, and can see which fonts are installed.
- Claude builds everything from Premiere's own text, clips, keyframes, effects and transitions. A finished clip that cannot be edited is refused until the person has agreed to it.
- Captions become a caption track or text clips. *Highlighted word* and *Filling line* are text clips too: the same line once for every word, with other words coloured. Long captions are placed in parts.
- Single words of a title can be given another colour, which does not show in Premiere yet (see above). Claude uses separate texts instead.

### Added (plugins)
- A *Plugins* page: 55 free plugins and packs for Premiere by other makers (panels, video effects, sound effects, colour looks, overlays, sounds). Each downloads from its own maker's release page with a progress bar, is checked against a fixed fingerprint, and is put where Premiere reads it; the page shows what is installed and removes it again. Claude knows what is installed and can use the effects, templates, overlays and sounds. The downloads and the copying were tried with the real files in stand-in folders; the plugins themselves have not been tried in Premiere.
- `docs/PLUGIN_CREDITS.md` names every maker, with a link to their work and its licence.
- Panels that are not signed are not installed, because Premiere's check of signatures is never switched off. Those only link to their maker's page.

### Added (full control, files, questions)
- The CEP panel can now change speed, add and remove effects and transitions (picture and sound), cut and move clips that have effects, add, remove, rename and lock tracks, play and stop, and show Claude the finished picture. This uses an interface Adobe does not document; *Full control of Premiere* in the settings switches it off.
- Project: bins, imports, names; create, copy, open, rename and resize sequences; in and out points; link and unlink; caption tracks; `.mogrt` templates; export.
- Files in the chat: text, tables, Word, Excel, PDF, web pages, pictures, ZIP, video and sound, with a preview. Conversions, cuts, colors, blur, green screen, masks, speed, reverse, equalizer, reverb and more as new files. Simple sounds made on the computer.
- Attached Word, Excel, PowerPoint and ZIP files are read.
- *Let Vibe Editor ask you*: a card with questions and ready answers before an edit. Off at first.
- Video search on Wikimedia Commons; links you paste can be opened.
- `docs/LIMITS.ar.md`: every limit, and what became of it.

### Changed
- The Arabic interface uses IBM Plex Sans Arabic, included with the program.
- Every tool does its job when pressed; nothing is typed (the page itself is closed for now, see below). Pauses, captions, beats, sound, zooms and simple edits run without Claude. One Undo takes the whole job back.
- Captions ask first who should listen (Whisper small, Whisper large-v3, Premiere's own transcription, or an attached subtitle file) and what should come out. They can cover the whole timeline.
- The button at the top opens a small window with only the language, the Claude engine, its model and the API key. Everything else is on its own *Settings* page.
- Up to 60 steps per reply instead of 12.
- The documents no longer name other products for Premiere, apart from the list on the *Plugins* page.
- The six-digit code is gone, and with it *Disconnect this panel*. Everything connects by itself with a key that never leaves the computer.
- The help window (`Vibe Editor.exe`) speaks the same 22 languages as the panel.
- The *Tools* page is hidden. Everything is asked for in the chat.
- Claude now uses Premiere's own transitions, effects, keyframes and caption tracks first, because those stay editable. Before it makes a rendered graphic, which does not, it says so and asks.

### Fixed (found by the first tries in Premiere itself)
- Vibe Editor stood still a few minutes after Premiere had started it, and every tool with it: Premiere gives it a pipe for its output that nobody reads, and that pipe was full.
- *Cut out pauses* said there were none when a recording had many sound tracks. It now does as many at a time as one edit can hold.
- Everything placed on the timeline through the CEP panel (cleaned sound, captions, library files, the second half of a cut) landed at the very start, over what was there. Premiere reads that time in ticks, not in the seconds its guide names.
- Cutting a clip needed an empty track. The razor is now used first, which needs none and keeps every sound channel.
- A checkpoint no longer stays open as a tab; it goes into the project folder *Vibe Editor checkpoints*.
- When Premiere refuses a step, the panel says why instead of "failed".
- A cross dissolve between two clips came out of black and could not be undone from the chat. It now takes in both clips and lies on the side of the cut it was asked for. Confirmed in Premiere Pro 26.5.1.
- An animated setting no longer counts as a mismatch because the playhead stood somewhere else.
- The language list in the Vibe Editor window no longer shows a bright blue bar over the chosen language.
- A long edit (about a minute or more) could make the next one be refused as out of date, so *Cut out pauses* stopped before closing the gaps.
- Some cuts landed one frame early.
- Trimming a clip worked but was reported as not having ended up as expected.
- Captions on a 50 or 60 frame timeline take half as long to make.
- *Mark the beats* counted every sound once for each sound track, so all markers fell in the first seconds. It now takes the loudest of the whole recording, each once.

### Added (phase 17: runs with Premiere)
- The panel starts Vibe Editor by itself, without a window, and it stops when Premiere closes.
- The panel no longer asks for a code. A browser opened by hand still does.
- `Vibe Editor.exe`: a help window in Arabic and English that shows what is ready and how to connect Claude. Optional desktop shortcut.
- About page: links, version, suggestions and problem reports with the log, sent to the project's GitHub repository.
- Guide in Arabic, and how to connect your own Claude Code.

### Changed (phase 17)
- The version with the panel no longer offers to start at sign-in.

### Added (phase 16: speech and cutting)
- The transcript of a recording opens in the chat, where you correct it and save. Captions, subtitles and search then use your words.
- Subtitle files (`.srt`, `.vtt`), with a button that shows the file in its folder.
- Caption styles: plain, highlighted word, filling line, building line, one word at a time; with color and size.
- Cutting by speech as well as by loudness, for noisy recordings, and cutting out chosen sentences.
- Sound cleaning: less steady noise, at a normal speaking level, as a new file. The original is kept.
- YouTube chapters, checked against YouTube's rules, ready to copy.
- A separate test installer, `VibeEditor-<version>-with-panel-setup.exe`, that adds a panel to Premiere.

### Added (CEP panel)
- A second Premiere panel, made with CEP, that needs no Creative Cloud app: the test installer copies its signed folder to the Windows account's own panel folder, and uninstalling removes it. Same chat and program as the UXP panel. **Never run in Premiere.**
- It cannot add or remove effects or transitions, and cuts a clip only when nothing would be lost. It says so instead of trying.

### Changed (CEP panel)
- The installer and *Settings > This computer* no longer look for Adobe's plugin installer; they say whether the panel has been added.

### Added (Claude plan and Premiere readiness)
- Settings shows how Claude Code is signed in (for example "your Claude plan (Max)"), with a button that opens Claude Code's own sign-in.
- Settings > This computer lists nine steps from "Premiere installed" to "timeline can be edited", each with what was found or the exact reason.
- `pnpm test:premiere`: one integration test for the real and the simulated Premiere. Every result is labelled. Run on the simulated one only so far.
- The installer ends with what it found: Claude Code and its sign-in, Premiere, and the panel, which is still not part of the normal build.
- Documents: Anthropic's terms and open questions, UXP or CEP.
- The Vibe Editor logo: in the chat, the pairing page, the browser tab, the Windows icon, the installer, the Premiere panel and the README. The files are in `assets/brand`.

### Changed (Claude plan and Premiere readiness)
- Claude Code with your own Claude plan is the default. It runs through its official command line. Vibe Editor never changes to an API key by itself, and does not start Claude Code when that would use one.
- When Premiere cannot be read, its own message is shown instead of "nothing is open".
- `pnpm package` refuses to replace a copy that is running, and can build elsewhere with `--to`.

### Removed (Claude plan and Premiere readiness)
- The Claude Agent SDK and its download.

### Added (phase 15: overlay pack)
- Ten more ready-made graphics, fifteen in all: flashes (flash, film burn, blink, strobe), picture moods (warm, night, film, dream and more), old TV, neon signs, pixel animation, safe-zone guides, words along a line, designed titles (paper, ink, marker, stamp, split, kinetic, gradient, glass), turning 3D shapes, and picture carousels. All are our own code; nothing new was installed or downloaded.
- A carousel uses pictures you attach or pictures in the asset library.
- Every ready-made graphic is listed in the Tools view, in all 22 languages.
- A warning when a graphic would flash more than three times in one second, or strobe for long.

### Changed (phase 15)
- Transparency in rendered graphics is stored with 8 bits instead of 16, which is all the pictures have. Moods, flashes and old TV use a fixed quality. In tests a film-grain mood became about five times smaller.

### Added (phase 13: installer)
- A Windows installer, `VibeEditor-<version>-setup.exe` (English and Arabic): for the current account only, no administrator rights, no downloads while installing, with its own Node.js and an LGPL build of FFmpeg. A portable zip has the same content. Neither is signed, and neither contains the Premiere panel.
- Settings > This computer: what was found on the computer, with a hint for whatever is missing.
- Two downloads on request, inside the app, each with its size, progress, Cancel and Remove: speech recognition (591 MB) and the component that lets the chat use Claude Code (2 MB). Every file has a fixed address, size and SHA-256.
- Your own Claude Code can use Vibe Editor's tools, if you tick that box while installing. Removals still wait for a yes in Vibe Editor's chat.
- An uninstaller that removes the program, its downloads and the Claude Code entry, and keeps your chats and settings unless you say otherwise.

### Changed (phase 13)
- Previews of graphics in the chat are VP9 video; the LGPL FFmpeg has no H.264 encoder.
- Starting Vibe Editor while it is already running opens the running one.

### Removed (phase 13)
- `Install.cmd`, `install.ps1` and `uninstall.ps1`.

### Added (phase 12: languages and the Tools view)
- The interface in 22 languages, chosen in Settings and starting from the computer's language: English, Arabic, Bengali, Chinese (Simplified and Traditional), Dutch, French, German, Hindi, Indonesian, Italian, Japanese, Korean, Persian, Polish, Portuguese, Russian, Spanish, Thai, Turkish, Urdu, Vietnamese. All but English are unreviewed drafts and say so.
- Right-to-left layout for Arabic, Persian and Urdu. Messages and names keep their own direction in any language.
- A Tools view: everything Vibe Editor can do, grouped and searchable. Picking one starts a request in the chat; what cannot be used now says why.
- `docs/TRANSLATING.md`.

### Changed (phase 12)
- The tool list the bridge sends now says why a tool cannot be used, including missing helper programs and workflows that are switched off.

### Added (phase 11: the real Premiere panel — written and tested against a stand-in, never run in Premiere)
- The Premiere panel: connection status, one-code pairing, and the chat inside the panel. It may contact the local Vibe Editor address only.
- Editing a real project: all fifteen operations, checkpoints and rollback through Premiere's documented interface, each change a named step in Premiere's undo list.
- Reading effects, their settings and keyframes, and transitions from a real sequence.
- `pnpm build:panel` packages the panel as a `.ccx` (not installed, not in the release).
- `docs/REAL_PREMIERE_CHECKLIST.md`: what a person with a licensed Premiere has to check.
- `docs/PRODUCTIZATION_PLAN.md`: research, licences, architecture and the roadmap from phase 11 on.

### Changed (phase 11)
- `/pair` accepts `withUi` from an executor and then also returns a token for the interface.
- The interface accepts its token from the address (`#token=…`) and removes it at once.
- The phase 0 test panel moved to `packages/panel/spike` (`build:spike`).

### Added (phase 10: hardening and packaging)
- `pnpm package`: builds `release/VibeEditor-<version>/` and a zip with the bridge and simulated Premiere as single files, the interface, `Install.cmd` / `install.ps1` (per-user, no administrator rights, optional start at sign-in), `uninstall.ps1` (keeps your data unless told otherwise), start files, and `THIRD-PARTY-NOTICES.txt`. No Premiere plugin is included.
- "Outcome unknown": a change that was sent to Premiere and never answered is recorded and shown as such, with what to do about it. A journal makes a bridge that stops mid-change report it at the next start.
- Long timelines: above 400 clips `sequence_read` lists a stretch at a time (`fromSeconds`, `toSeconds`), with each track's totals.
- Pairing locks after five wrong codes, for longer each time.
- `docs/USER_GUIDE.md`.

### Changed (phase 10)
- Taking an effect off a clip now waits for your confirmation, like removing a clip.
- A confirmation carries the revision of the steps you saw; a yes to steps that have since changed is refused. (Wire change: `ui.chat.confirm` now requires `revision`.)
- Checking a plan no longer copies the whole sequence for every step (about 160 times faster on 5,000 clips).
- The largest accepted message grew from 8 MB to 48 MB.
- The confirmation text for removing a clip names its place and length.
- The interface can be framed only by itself and by `VIBE_ALLOWED_ORIGINS`.

### Fixed (phase 10)
- A plan interrupted by Premiere disconnecting or timing out was reported as "failed, nothing changed".
- A step that Premiere applied but that could not be read back was reported as failed.
- Helper programs (FFmpeg, the headless browser, the speech worker) inherited the bridge's environment, including an API key set there.
- A very large text attachment was read into memory whole.
- A render or a hung speech worker could hold its queue with no time limit.

### Added (phase 9: workflow packs)
- Workflow packs in `tool-packs/`: a folder with `pack.json` (what it is, when to use it, what it relies on) and `instructions.md` (the steps Claude follows). Five come with Vibe Editor: cut out pauses, captions from speech, zooms and fades, mark the beats, find the highlights.
- Claude sees a one-line list of the packs that are switched on and can run, and fetches a pack's steps with `workflow_open` when a request matches.
- Three helper tools that work out an edit without changing anything: `cleanup_plan` (pauses), `captions_make` (transcribe, break into lines, render caption graphics), `motion_plan` (punch-in, slow zoom, pop, fades).
- `timeline_edit` accepts `prepared`: the id, or several ids, of edits a helper worked out. They go through the same checks, checkpoint, verification and confirmation as any other edit, and are refused if the timeline has changed since.
- A "Workflows" section in the settings sheet with a switch for each pack and the reason when one cannot run. Switching a pack off removes it and its helper from Claude's next reply.
- Your own packs: a folder in `packs\` inside the data folder. They start switched off, are text only, and cannot give Claude tools it does not already have.

### Changed (phase 9)
- `timeline_edit`'s `snapshotVersion` is required only with `operations`.
- The bridge tells the interface again what is available when Premiere connects or disconnects.

### Added (phase 8: assets)
- An asset library in the data folder: every file is stored once (named by its content), with its source, author, licence and credit line. The bridge never deletes from it.
- Search for pictures and sounds through Openverse. Only CC0, public domain, CC BY and CC BY-SA results are accepted; everything else is left out and counted.
- Downloads go only to a fixed list of hosts, over https, with every redirect checked, a size limit, and the file's kind judged from its first bytes.
- Tools for Claude: `assets_search`, `asset_add` (a search result or an attached file) and `assets_credits`.
- A timeline operation, `asset.place`: a sound on an audio track, a picture or video on a video track. The path comes from the library's record, never from the model.
- Asset tiles in the chat, with a picture or a play button, the author and the licence. Previews are fetched by the bridge; the interface never talks to the web.
- `VIBE_ASSET_SEARCH=off` keeps asset search on your own computer.

### Added (phase 7: creative generation)
- `packages/renderer`: draws a web page frame by frame in a headless, isolated Chrome or Edge and encodes it as ProRes 4444 with an alpha channel, plus a small preview. Frame N is always drawn at exactly N / fps, CSS animations are stepped to that time, and the same input gives the same pixels.
- Five templates in `templates/`: counter (ticks at chosen moments, optional burst at the end), title, lower third, captions, shape burst.
- Tools for Claude: `graphics_templates` and `graphic_create` (from a template, from a page Claude writes, or as a changed version of an earlier graphic). Claude is shown frames of what it made.
- Two timeline operations: `graphic.place` and `graphic.remove`. The file path is always filled in by the bridge from its own record, never taken from the model.
- A graphic appears in the chat as a playable preview card.
- `VIBE_BROWSER_PATH` for a browser installed somewhere unusual.

### Added (phase 6: context intelligence)
- Speech to text on your own computer: `services/analysis/transcribe.py` (faster-whisper), started by the bridge one job at a time. Uses an NVIDIA graphics card when it can and the processor otherwise. Transcripts are kept on disk, so the same stretch of the same file is transcribed once.
- Tools for Claude: `media_transcribe` (what is said, with times), `speech_search` (where a word or phrase is said, in a clip, an attachment or the whole timeline), `media_sounds` (sudden sounds), `media_overview` (a grid of small frames placed where the picture or sound changes).
- For timeline clips every result is in timeline time, worked out through the clip's trim; only the part of the file the clip uses is analysed.
- A long transcription answers "still listening" with its progress and carries on in the background.
- `VIBE_PYTHON_PATH`, `VIBE_WHISPER_MODEL` and, for the simulated Premiere, `VIBE_SIM_MEDIA` (real media files for its clips).
- Real-Premiere adapter reads each clip's media file path (written against Adobe's type definitions; never run).

### Added (phase 5: editing tool expansion)
- Nine new editing operations, all through the same check, checkpoint, verify and record pipeline: `clip.split`, `clip.rename`, `track.setMuted`, `effect.add`, `effect.remove`, `effect.setParam`, `effect.setKeyframes`, `transition.add`, `transition.remove`.
- Clips now carry their effects (including the built-in Motion, Opacity and Volume), each setting's value, limits and keyframes, and the transitions at their two ends.
- Easing by closely spaced keyframes (`easeIn`, `easeOut`, `easeInOut`, `hold`), because Premiere's scripting interface gives no control over curve handles.
- The connected Premiere reports its catalog of effects and transitions; an effect that is not in it is refused before anything runs.
- Two more tools for Claude: `clip_effects` (a clip's effects, settings and keyframes) and `effects_list` (what this Premiere has installed).
- Simulated Premiere: a small stand-in catalog (eight effects, four transitions) and all nine operations.

### Changed (phase 5)
- Cutting a clip and removing an effect are applied without a question (nothing leaves the timeline) but are put back with Restore, from the checkpoint, rather than step by step.
- A change to effects, transitions or track mute now counts as a change to the timeline for anything waiting on it.

### Changed
- **The interface is now a single chat.** The separate Timeline, Change Preview, Activity, Tools and other pages are gone; what they did runs behind the chat as tools Claude uses.
- **Ordinary edits you ask for are carried out directly** instead of waiting as a plan for approval. Each one saves a checkpoint first, is checked against the expected result, and appears in the chat as one line with an Undo button. Removing a clip still waits for your answer on a card in the chat. A setting, "Ask me before every change", makes every edit wait.
- Engine tools: `plan_propose` is replaced by `timeline_edit`, with `timeline_undo` and `history_read` beside it. Tool calls are no longer listed in the chat; a small working indicator says what Claude is doing, and the details go to the log.
- The executor refuses to remove anything, or to work without a checkpoint, when the approval it is given is the standing rule rather than the person's own.
- After a change, the bridge waits for the fresh timeline before the next step, so several edits in a row are not refused as out of date.
- `pnpm --filter @vibe/bridge live:claude-code` is replaced by `pnpm live`, which runs the whole chat (bridge, simulated Premiere, your Claude Code) for one request.

### Removed
- Mini timeline, Change Preview with the manual plan composer, Activity and Tools pages. Their logic (snapshots, plans, history, tool registry) is kept and used by the chat.

### Added (chat-first redesign)
- Attachments in chat: pictures, video, audio and text, by button, paste or drag and drop, with previews and upload progress. Files are kept in the bridge's data folder, only for the current chat.
- Tools for looking and listening, through FFmpeg: `attachment_view`, `media_frames`, `media_scenes`, `media_silence`. Left out when FFmpeg is not installed.
- Confirmation cards and Undo/Restore buttons in the chat; Claude is told about your answers and undos with your next message.

### Added
- Planning documents: master plan, architecture, features, verified API capabilities, roadmap, security design, decision log.
- Phase 0 spike harness: a UXP spike panel, a spike server, generated test media, and a Claude Code Agent SDK spike.
- `@vibe/protocol`: versioned message schemas and a reconnecting, authenticating WebSocket client.
- `@vibe/bridge`: loopback-only HTTP and WebSocket server with one-time pairing codes, hashed tokens, `Host` and `Origin` checks, role-separated channels, redacting logger, and static hosting of the interface.
- `@vibe/mock-premiere`: simulated Premiere executor that reports a capability map.
- `@vibe/ui`: interface shell with nine sections, pairing screen, connection status, and a capability view.
- Open-source project files: Apache-2.0 licence, NOTICE, contributing guide, security policy, setup, compatibility matrix, troubleshooting, release process, sample configuration.
- Sequence snapshots: schema for tracks, clips, markers and selection, with snapshot versioning and an out-of-date flag.
- Time helpers: timeline-to-source mapping (trim, speed, reverse), timecode formatting, frame snapping.
- `@vibe/executor-core`: the `PremiereAdapter` compatibility boundary and the executor session (change watching, debounced re-reads, playhead polling with heartbeat, navigation commands).
- Bridge context store with snapshot diffing; navigation routing (`ui.navigate`, `ui.select`) with stale-snapshot and unknown-clip refusal, per-channel message enforcement, and command timeouts.
- Simulated Premiere now holds an in-memory project and accepts typed commands (`play`, `pause`, `move`, `trim`, `remove`, `close`) to imitate editing.
- Mini timeline: live tracks, clips, markers, playhead and selection; click or drag the ruler to move the playhead, click to select, zoom and fit controls, sync indicator.
- Project summary in the Project Context section.
- `packages/panel/src/adapter.ts`: read layer for real Premiere, type-checked against the 26.5.1 definitions only.
- Editing operations (move, trim, remove, enable/disable clip, add/remove marker) with a pure simulator used for validation, before/after previews, inverse generation and verification.
- Approval pipeline in the bridge: propose, review, edit a step, approve all or selected (dependencies enforced), reject. Plans are re-checked whenever the timeline changes, and a decision on an outdated revision is refused.
- Plan execution in the executor: refuses anything not fully approved or prepared against an older timeline, takes a checkpoint, runs each step, verifies it against the prediction, stops at the first failure.
- Undo (inverse operations) and roll back to checkpoint, both started only by the person.
- Tool registry with classes and capability filtering; editing tools are never callable by an AI engine.
- Activity history stored in SQLite (Node's built-in driver).
- Interface: Change Preview with before/after strip and a manual plan composer, Activity, Tools.
- Two interchangeable AI engines behind one interface. **Claude API**: streaming tool loop on the Messages API with your own key, prompt caching, explicit model, typed error messages. **Claude Code**: the Claude Code installed on the computer, driven through the Claude Agent SDK with its own tools switched off.
- Engine tools: `sequence_read` and `plan_propose` only, built from the tool registry, which refuses to hand an engine anything that changes the project. A proposal built on an outdated timeline is refused.
- Chat in the bridge and the interface: streamed replies, tool activity, plans shown inline for approval, Stop, New chat. Switching engine hands the conversation over as text.
- API key storage: encrypted with Windows DPAPI for the current Windows account, kept only by the bridge. A test scans the log, database, settings, socket traffic and the plugin and interface sources for the key.
- Settings: choose engine and model, save or remove the API key. The active engine and model are always shown in the top bar.
- System prompt stating what Vibe Editor can and cannot do, and that a proposed plan is never to be described as applied.
- `pnpm --filter @vibe/bridge live:claude-code`: one small real request through your Claude Code, to check the engine on your own computer.

### Known limitations
- Nothing has been run inside real Premiere Pro. Nine of the ten phase 0 assumptions are untested.
- The Claude API engine has not been run against Anthropic's API: no API key was available during development. Its request loop is covered by tests with recorded responses only.
- The Claude Code engine was run live (Claude Code 2.1.327, three small requests). Offering it in a public release still has to be confirmed against Anthropic's terms (decision D11).
- Not built from the phase 4 plan: the MCP server for connecting an outside Claude Code or Claude Desktop, attachments in chat, tool search, conversation compaction. The chat is kept in memory and is lost when the bridge restarts.
- Claude knows clip names, times, tracks and markers. It cannot see or hear the footage (phase 6).
- Editing works only on the simulated Premiere. The real adapter's write layer is deliberately not implemented and reports `plan.execute` as unavailable, so every editing tool is hidden on real Premiere.
- Checkpoints on the simulated Premiere live in memory and are lost when it restarts.
- Trimming cannot check how much source media exists beyond a clip's out point; verification after the change is the safeguard.
- No insert, overwrite, import or bin operations yet.
- The real Premiere plugin is only the spike panel. The real read layer (`adapter.ts`) has never run in Premiere and is not yet wired into a panel screen.
- On real Premiere, edits will be detected by re-reading the sequence about every 1.5 seconds, because Premiere has no clip-edited event; the cost of that on large sequences is unmeasured.
- Clip ids are only valid for one snapshot, so a clip that moves is reported as removed and added on real Premiere.
