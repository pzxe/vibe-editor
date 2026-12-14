# Vibe Editor — Verified API Capabilities

Researched 2026-12-12 against the official Adobe docs source (`AdobeDocs/uxp-premiere-pro`, last commit 2026-11-04), the `@adobe/premierepro` type definitions, and the official Claude docs.

**Development target:** Premiere Pro 2026 **26.5.1**. The current public release is 27.0; some APIs below need 27.0 or the 27.1 beta and are marked.

Legend: **Yes** = documented and available on 26.5. **Partial** = works with stated gaps. **No** = not in the published API. *Inferred* = concluded from absence in the reference, not stated by Adobe. *Untested* = documented but behaviour must be confirmed in Phase 0.

Docs URL pattern: `https://developer.adobe.com/premiere-pro/uxp/ppro-reference/classes/<classname>/`

---

## 1. Premiere Pro UXP API

### 1.1 Project and media

| Capability | Status | API |
|---|---|---|
| Read active project, bins, items | Yes | `Project.getActiveProject()`, `project.getRootItem()`, `FolderItem.getItems()`, `ClipProjectItem.cast()` |
| Media path, proxy, offline state, duration | Yes | `getMediaFilePath()`, `getProxyPath()`, `isOffline()`, `Media.getDuration()` (26.5) |
| Project and XMP metadata read/write | Yes | `Metadata.getProjectMetadata()`, `getXMPMetadata()`, `createSetProjectMetadataAction()` |
| Footage interpretation | Yes | `clip.getFootageInterpretation()`, `createSetFootageInterpretationAction()` |
| Project panel selection | Yes | `ProjectUtils.getSelection(project)` |
| Import files | Yes | `project.importFiles(paths, suppressUI, targetBin, asNumberedStills)` — returns only a boolean, so the bin must be re-scanned to find the new items |
| Create, move, rename, remove bins and items | Yes | `createBinAction`, `createMoveItemAction`, `createRenameBinAction`, `createRemoveItemAction` |
| Create sequence | Yes | `createSequence(name)`, `createSequenceWithPresetPath()` (26.3), `createSequenceFromMedia()` |
| Clone sequence | Yes | `sequence.createCloneAction()` — the basis of our checkpoint system |
| Open, activate, close sequence | Yes | `openSequence`, `setActiveSequence`, `closeSequence` (26.2) |

### 1.2 Reading a sequence

| Capability | Status | API |
|---|---|---|
| Tracks and clips with start/end/in/out | Yes | `getVideoTrack(i)`, `track.getTrackItems()`, `getStartTime()`, `getEndTime()`, `getInPoint()`, `getOutPoint()` |
| Clip speed, disabled, adjustment-layer flags | Yes (read) | `getSpeed()`, `isSpeedReversed()`, `isDisabled()`, `isAdjustmentLayer()` |
| Playhead position | Yes (poll) | `sequence.getPlayerPosition()` |
| Selection read/write | Yes | `getSelection()`, `setSelection()` (synchronous since 26.3), `clearSelection()` |
| Sequence settings | Yes | `getSettings()`, `getFrameSize()`, `getTimebase()` |
| Work area | Yes | `WorkAreaUtils` (26.5) |
| Track lock state, track targeting, A/V link relationships | No | not in the reference |

### 1.3 Timeline editing

| Capability | Status | API / note |
|---|---|---|
| Insert clip | Yes | `SequenceEditor.createInsertProjectItemAction()` — a track index past the last track creates a new track |
| Overwrite clip | Yes | `createOverwriteItemAction()` |
| Remove clips, ripple or lift | Yes | `createRemoveItemsAction(selection, ripple, mediaType, shiftOverlapping)` |
| Move clip in time | Yes | `trackItem.createMoveAction(tickTime)` |
| Move clip to another track | Partial | clone to the other track, then remove the original |
| Trim | Yes | `createSetInPointAction`, `createSetOutPointAction`, `createSetStartAction`, `createSetEndAction` |
| Enable/disable, rename clip | Yes | `createSetDisabledAction`, `createSetNameAction` |
| Mute track, rename track | Yes | `track.setMute()`, `createSetNameAction()` (26.3) |
| **Razor / split** | **No on 26.5** | `createRazorTrackAction` exists only in the 27.1 beta types. Workaround: clone the clip and trim both copies (*untested*) |
| **Change speed/duration** | **No** | read-only |
| **Add/remove/lock/target tracks** | **No** | only implicit creation on insert |
| **Link/unlink, group, nest** | **No** | |
| Scene edit detection (Premiere's own) | Yes | `SequenceUtils.performSceneEditDetectionOnSelection()` |

### 1.4 Transactions and undo

- Every `create*Action` must be called inside `project.lockedAccess(() => { ... })` (mandatory since 26.3).
- Actions are committed with `project.executeTransaction((compound) => { compound.addAction(a) }, undoString)`.
- Both callbacks are **synchronous**. All async reads must finish before entering the lock.
- One transaction appearing as one named undo entry is *inferred* from the signature and must be confirmed in Phase 0.
- No programmatic "undo" call is documented. Rollback is therefore built on checkpoints (cloned sequences) and computed inverse operations.
- Not undoable: `attachProxy`, `changeMediaFilePath`. `insertMogrtFromPath` and `setMute` are direct calls, not Actions.

### 1.5 Effects, keyframes, transitions

| Capability | Status | API / note |
|---|---|---|
| List and create video effects | Yes | `VideoFilterFactory.getMatchNames()`, `createComponent(matchName)` |
| Audio effects | Partial | `AudioFilterFactory.createComponentByDisplayName()` — display name only, likely locale-sensitive (*inferred*) |
| Add/insert/remove effect on a clip | Yes | `getComponentChain()`, `createAppendComponentAction`, `createInsertComponentAction`, `createRemoveComponentAction` |
| Read/write parameters | Yes | `component.getParam(i)`, `param.createKeyframe(value)`, `createSetValueAction()` — parameters are addressed **by index** |
| Keyframes add/remove/list | Yes | `createSetTimeVaryingAction`, `createAddKeyframeAction`, `createRemoveKeyframeAction`, `getKeyframeListAsTickTimes()` |
| Interpolation mode | Partial | LINEAR, BEZIER, HOLD only. **No bezier handle or ease control** (*inferred*). Custom easing must be approximated with dense keyframes |
| Motion, Opacity, Volume | Yes | reached as components in the clip's component chain; no dedicated API |
| Video transitions | Yes | `TransitionFactory.createVideoTransition()`, `createAddVideoTransitionAction()` |
| **Audio transitions** | **No** | |

### 1.6 Text, graphics, captions

| Capability | Status | Note |
|---|---|---|
| **Create text or shape layers (Essential Graphics)** | **No** direct call | no API exists (*inferred*). The CEP panel gets there another way: the bridge reads the *Basic Title* template that Premiere keeps on the person's own computer, writes the words, font, size, colour and place into a copy, and the panel places the copy (`text.place`, `packages/bridge/src/texts/`). Adobe's file is never shipped. Untried in Premiere |
| Insert a `.mogrt` template | Yes | `SequenceEditor.insertMogrtFromPath(path, time, vTrack, aTrack)` |
| Set MOGRT parameters | Partial | via the component chain; Adobe staff confirm full parameter enumeration is "coming soon". `MogrtText` (text, font, size) needs **27.0** and handles single-run text only |
| **Create or edit captions, import SRT** | **No** | `CaptionTrack` is effectively read-only |

### 1.7 Markers, export, transcript, playback

| Capability | Status | API / note |
|---|---|---|
| Sequence and project-item markers CRUD | Yes | `Markers.getMarkers()`, `createAddMarkerAction`, `createMoveMarkerAction`, `createRemoveMarkerAction` |
| Markers on a timeline clip instance | No | |
| Export a still frame | Yes | `Exporter.exportSequenceFrame(seq, time, filename, path, w, h)` — on 26.x calls must be awaited one at a time |
| Export sequence | Yes | `EncoderManager.exportSequence()` with an `.epr` preset; immediate, or queued to Media Encoder (26.5 installed) |
| Export XML / OTIO / AAF | Yes | `ProjectConverter` |
| Render previews, list installed presets | No | |
| Read Premiere's transcript | Yes | `Transcript.exportToJSON(clipProjectItem)`, `hasTranscript()` (26.3) — per source clip; JSON schema undocumented |
| Trigger Premiere's transcription | Yes | `Transcript.transcribeClipProjectItem(clip, {language})` (26.5) |
| Import a transcript | Yes | `Transcript.importFromJSON()`, `createImportTextSegmentsAction()` |
| Set playhead | Yes | `sequence.setPlayerPosition(TickTime)` |
| **Play/stop the program monitor** | **No** | source monitor only |

### 1.8 Events

Available: `ProjectEvent` (OPENED, CLOSED, DIRTY, ACTIVATED, PROJECT_ITEM_SELECTION_CHANGED), `SequenceEvent` (ACTIVATED, CLOSED, SELECTION_CHANGED), track events (TRACK_CHANGED, INFO_CHANGED, LOCK_CHANGED), import/export completion, encoder progress.

- **There is no playhead-moved event.** The playhead must be polled.
- **There is no explicit clip-edited event.** `TRACK_CHANGED` and `DIRTY` are the candidates; their exact firing behaviour is undocumented (*untested*).

### 1.9 UXP runtime (the panel itself)

| Capability | Status | Note |
|---|---|---|
| `fetch`, `WebSocket` client | Yes | domains must be listed in the manifest. `ws://localhost` is not mentioned in the docs but is used by Adobe's own sample and by Bolt UXP (*untested here*) |
| Host a server inside the plugin | No | client only |
| Spawn a process, Node built-ins | No | `shell.openPath()` can launch a file but cannot pass arguments or read output, and shows a consent dialog |
| Native code | Yes, optional | C++ hybrid addons (`.uxpaddon`) since 26.2. Needs Visual Studio 2022, which is not installed |
| `<webview>` | Yes | local or allow-listed content, message bridge via `postMessage`. Uses WebView2 (installed: "UXP WebView Support 1.6.1") |
| Native panel HTML/CSS | Limited | no CSS animations or transitions, 2D canvas with broken gradients and `clearRect` on Windows, limited SVG |
| File access | Yes | plugin-data and temp folders by default; pickers or `fullAccess` by permission |
| Drag from panel into the timeline | 27.0+ only | |
| Secure storage | Yes | `secureStorage` |
| Keyboard shortcuts for plugin commands | No | "not available in Premiere yet" |

### 1.10 Other Adobe routes

- **CEP + ExtendScript** still run in 26.x/27.0 and reach some gaps (QE DOM razor, etc.). Adobe's roadmap: no new CEP panels on the Marketplace after December 2027, disabled by default December 2028, removal December 2029.
- **C++ SDK** (effects, transitions, importers, exporters): can render pixels with animatable parameters; cannot edit the timeline. Requires Visual Studio 2022 and the After Effects SDK.
- **The CEP panel** uses documented ExtendScript only; what it can and cannot do is the table in [UXP_OR_CEP.md](UXP_OR_CEP.md).
- **Development tooling:** UXP Developer Tool (standalone, from Creative Cloud Desktop) loads, reloads, debugs and packages plugins. VS Code is not required.

---

## 2. Claude integration

### 2.1 Mode A — Claude Code

| Item | Finding |
|---|---|
| Supported way to drive Claude Code from a local program | `claude -p --output-format stream-json` (used since D114), or the Claude Agent SDK (used before) |
| Use the installed CLI | `pathToClaudeCodeExecutable` option |
| Custom tools | in-process MCP server via `createSdkMcpServer()` and `tool()`, with annotations |
| Approval hook | `canUseTool(toolName, input)` callback; `disallowedTools` removes Bash/Edit/Write |
| Sessions | `resume`, `continue`, `forkSession` |
| Images in | base64 image blocks in user messages |
| Embed the Claude Desktop UI, or inject messages into a running Desktop session | **Not supported.** No documented API |
| External Claude Code / Claude Desktop sessions using our tools | Yes, through an MCP server. Claude Code supports localhost HTTP and stdio; Claude Desktop needs stdio |
| Dynamic tool lists | MCP `notifications/tools/list_changed`; honoured by interactive Claude Code. Behaviour in SDK sessions not stated (*untested*) |
| Large tool catalogs | Claude Code tool search is on by default and loads tools on demand |

**Licensing constraint (verified, important).** Anthropic's docs state that third-party products, including those built on the Agent SDK, must use API-key authentication and may not offer claude.ai login or route requests through Pro/Max plan credentials on behalf of users. The same page says this does not prevent an end user from signing in to the unmodified Claude Code binary with their own subscription. Consequences:

- Running Vibe Editor **for your own use**, driving your own installed and logged-in Claude Code, appears to fall inside that carve-out (*inferred, not an explicit grant*).
- If Vibe Editor is ever **distributed to other people**, whether Mode A may be in it is an open question: see [ANTHROPIC_TERMS.md](ANTHROPIC_TERMS.md).
- The bridge must never read, copy or store Claude Code's credential file or tokens.
- If `ANTHROPIC_API_KEY` is present in the environment, headless Claude Code uses it and bills the API instead of the subscription. The bridge does not hide it; it refuses to start Claude Code and says so (D115).

### 2.2 Mode B — Claude API

| Item | Finding |
|---|---|
| Models | `claude-sonnet-5-5` (default candidate), `claude-opus-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`. All accept images and tools, 1M context |
| Tool loop | Manual loop over the Messages API with streaming. The SDK tool runner has no approval hooks, so it is not suitable |
| Thinking | `thinking: {type: "adaptive"}` with `output_config.effort`. `temperature`/`top_p`/`top_k` must be omitted |
| Prompt caching | `cache_control: {type: "ephemeral"}`, up to 4 breakpoints; tools and system prompt cached |
| Large tool catalogs | tool search tool with `defer_loading: true` |
| Vision limits | up to 600 images per request, 10 MB each; over 20 images each must be at most 3000 px. Practical budget: about 20 pre-resized frames per request |
| MCP connector to localhost | **Not possible.** The API's MCP connector needs a publicly reachable server. Mode B calls our tool registry directly |
| **Audio input** | **Not supported.** Speech must be transcribed locally or by Premiere |
| Key storage | no Windows-specific guidance in the docs; we use DPAPI / Credential Manager in the bridge |

---

## 3. Items that must be proven in Phase 0 before design is final

1. `ws://127.0.0.1` and `http://127.0.0.1` from a UXP panel in Premiere 26.5.1 on Windows.
2. A `<webview>` loading the UI from the local bridge, with media playback.
3. One `executeTransaction` equals one undo entry.
4. Firing behaviour of `TRACK_CHANGED`, `DIRTY`, `SELECTION_CHANGED`.
5. Clone-and-trim as a razor substitute, including linked audio.
6. `exportSequenceFrame` reliability and speed when called serially.
7. Transcript JSON schema, and whether it carries word-level timestamps.
8. MOGRT insertion and parameter editing on 26.5.1.
9. Agent SDK using the installed Claude Code login with no API key set.
10. `shell.openPath` launching the bridge launcher file.

## 4. Coverage after phase 5

What each "Yes" or "Partial" row above has become. "Built" means built and tested on the simulated Premiere only.

| Capability | State | Where, or why not |
|---|---|---|
| Tracks, clips, markers, selection, playhead, sequence settings | Built | snapshot and `sequence_read`; real-Premiere read code written, never run |
| Move in time, move between tracks, trim, enable/disable | Built | `clip.move`, `clip.trim`, `clip.setDisabled` |
| Remove clips | Built (lift only) | `clip.remove`; ripple removal not built |
| Rename clip, mute track | Built | `clip.rename`, `track.setMuted`; renaming a track not built |
| Razor / split (No on 26.5) | Built as clone-and-trim | `clip.split`; the clone-and-trim route is unproven in Premiere |
| List and create video effects | Built | catalog sent at connection, `effects_list`, `effect.add`, `effect.remove` |
| Read/write parameters; Motion, Opacity, Volume | Built | `clip_effects`, `effect.setParam`; menu, curve and mask settings are shown but not settable |
| Keyframes; interpolation | Built | `effect.setKeyframes`; linear and hold directly, eased moves by sampling (D60) |
| Video transitions | Built | `transition.add`, `transition.remove`, one per clip end |
| Sequence markers | Built | `marker.add`, `marker.remove`; moving a marker is remove + add |
| Audio effects | Dropped for now | display-name addressing (D62) |
| Insert / overwrite clip, import files, bins, create sequence | Later | phase 8 (assets): needs the project's items in the snapshot |
| Clone, open, activate sequence | Partly | cloning is the checkpoint mechanism; opening and switching not built |
| MOGRT insert and parameters | Moved | phase 7 (D62) |
| Still-frame export, sequence export, XML/OTIO/AAF | Dropped for now | needs a licensed Premiere (D62) |
| Transcript read, trigger, import | Later | phase 6 |
| Project and XMP metadata, footage interpretation, work area, project-panel selection | Not planned yet | no request has needed them |
| Scene edit detection (Premiere's own) | Not planned | FFmpeg scene detection is used instead (D56) |
