# Vibe Editor — Security

## 1. Assets to protect

1. The Premiere project and media files.
2. Other files on the machine.
3. The Claude API key and the Claude Code login.
4. The local bridge, which can change the project.

## 2. Trust boundaries

| Source | Trust | Rule |
|---|---|---|
| The user, in the panel | trusted | only source of confirmations, undo and rollback |
| Bridge code, panel code | trusted | |
| Claude's output | untrusted for actions | may read, and may make non-destructive, checkpointed, verified edits through `timeline_edit`; cannot remove anything without the person's confirmation |
| External MCP clients | same as Claude | identical tool classes and rules (not built yet) |
| Web pages, asset metadata, transcripts, on-screen text in frames | untrusted data | never treated as instructions |
| Tool packs | trusted only after the user enables them | declared permissions, shown before enabling |

## 3. Secrets

- The API key is entered once in Settings, sent to the bridge over the paired local channel, and stored encrypted with Windows DPAPI for the current user. It is never written to the plugin folder, the UI bundle, logs, the history database, or the project.
- The UI can only ask "is a key set?" and "replace/remove key". It can never read the key back; it is shown the last four characters so the person can tell keys apart.
- DPAPI is reached through Windows PowerShell's `ProtectedData` class. The key goes in and out on standard input and output, never on a command line or in a temporary file. A key file that cannot be decrypted (copied from another computer or account) is treated as "no key".
- If `ANTHROPIC_API_KEY` is set in the bridge's own environment it is used when no key is saved. It is not written anywhere.
- An automated test saves a key, runs a chat turn, then searches the log, the database, the settings file, every message sent to the interface, and the plugin and interface sources for it.
- The bridge never reads, copies or stores Claude Code credentials. Mode A runs the unmodified installed `claude` executable, which manages its own login. `claude auth status` is asked for the kind of sign-in and the plan; the e-mail address and organisation in its answer are dropped and never logged.
- Mode A runs only with the person's Claude plan. This is checked before each reply, and again from what the session itself reports before the model runs. There is no fallback to an API key in either direction (tested).
- The MCP server for a reply listens on 127.0.0.1, accepts only a random key made for that reply, refuses anything sent by a web page, and closes with the reply. The key travels in the environment of the `claude` process, never in a file or on a command line.
- Helper programs do not get credentials. FFmpeg, the headless browser and the speech worker are started with an environment from which every `ANTHROPIC_*` variable and every variable whose name ends in KEY, TOKEN, SECRET or PASSWORD has been removed (`childEnv`, tested). Claude Code gets the environment as it is: hiding a key from it would be switching off one of its sign-in methods. Vibe Editor does not start it then.
- Mode A's session is checked before the model runs: if it contains any tool or MCP server that Vibe Editor did not provide (an account connector, a plugin, a project server), the turn is stopped. Such a tool could change the project without approval.
- Logs redact anything matching key patterns and all `Authorization` headers.

## 4. The local bridge

- Binds to `127.0.0.1` only. Never `0.0.0.0`.
- **Connecting:** there is no code to type (D141). At every start the bridge makes a new key of 32 random bytes and leaves it in two files of this Windows account: `connect-key.txt` in the data folder and `panel-key.txt` for the panel. The panel reads it; a browser page that Vibe Editor opens gets it after the `#` of the address, which is never sent over the network and is removed from view at once. It is exchanged at `/connect` for a token, which the interface keeps in `localStorage` for the bridge's own origin and the bridge keeps as a hash. Every WebSocket connection and every `/api/` request must carry the token; `/health` and the interface's static files need none.
- **What the key protects against:** websites, which can neither read files nor pass the origin check. It cannot be guessed. It does not protect against other programs of the same Windows user; those could change the project anyway.
- **Framing:** the interface may be embedded only by itself and by origins listed in `VIBE_ALLOWED_ORIGINS`.
- **Origin and Host checks** on every request, so a web page in the user's browser cannot call the bridge, and DNS rebinding fails.
- Separate channel roles: the *executor* channel (panel host) is the only one that can receive Premiere operations; the *UI* channel is the only one that can approve plans.
- Message schemas are validated with zod on both ends. A message that does not fit a schema is answered with an error and not acted on.
- *Not built:* an MCP endpoint for outside clients. Earlier versions of this document described one; nothing of the kind exists, and Claude Code is reached only by the bridge starting it.

## 5. Who may change the project (revised by the chat-first redesign, D51–D53)

The first design required the person to approve every plan. The chat-first redesign replaced that with a narrower rule, at the project owner's request: **an ordinary edit the person asked for runs without a second step; anything that removes something needs the person's own confirmation.** What enforces it:

- Raw editing operations are still not callable by the model. Its only route is `timeline_edit`, which hands a list of typed operations to the same pipeline as before: schema validation, a check against the current timeline version, simulation, checkpoint, execution, verification, history.
- The bridge applies an edit directly only when every operation is outside the destructive set (`clip.remove` and `effect.remove`: the things of the person's that cannot be rebuilt step by step), every step can run, and the setting is not "ask me before every change". Such a run is recorded as approved by *policy* and always takes a checkpoint.
- Otherwise the edit waits, and only a `ui.chat.confirm` message from the paired interface channel can release it. The message carries the plan's id and the revision of the steps the person was shown; a yes for an older revision is refused (`stale_revision`, tested), so steps that were re-worked after the timeline changed are never approved unseen. The model has no tool that confirms.
- The executor checks again, independently of the bridge: under a policy approval it refuses any destructive operation and any run without a checkpoint; under any approval it refuses operations that are not listed, and plans prepared against an older timeline.
- Undo from the chat is the person's action. The model can undo only its own recorded edits, only by non-destructive inverse operations, and not at all in "ask" mode. Restoring a checkpoint is the person's alone.
- Changing the setting (`ui.autonomy.set`) is accepted only from the interface channel.

What this gives up, stated plainly: a model that is misled, for example by text inside an attachment, can now move, trim, disable or mark things without the person seeing a plan first. Those edits are visible in the chat, verified, checkpointed and undoable, and it cannot remove a clip or an effect. It can take one of Vibe Editor's own graphics off the timeline (the file is kept), and remove a transition or a marker, each of which the person can undo. People who want the old behaviour turn on "ask me before every change".

## 6. File system

- Attachments are accepted only from the paired interface (bearer token, origin check), are size-limited, and are stored under the bridge's data folder with a generated name; the person's file name is kept as a label only. They are deleted when the chat is cleared or the bridge starts. When served back for previews they carry `nosniff` and a sandboxing content-security policy, and a file is served under a picture, video or audio type only when both its kind and its declared type say so; everything else is a plain download.
- FFmpeg is run without a shell, with a fixed argument list, a time limit, and input restricted to local files (`-protocol_whitelist file`). Its inputs are attachment files and media paths reported by Premiere. The encoder used for graphics has no per-call limit; a whole render is stopped after 30 minutes. The speech worker is stopped after two hours (two minutes for its start-up check).
- Speech recognition is a Python program the bridge starts without a shell, with a fixed argument list. It is given one WAV file that the bridge itself made with FFmpeg in its data folder, and it answers on standard output only. No path, model name or option comes from the model: the model names a clip or an attachment by id, and a language code that must match `^[a-z]{2,3}$`. Transcripts are stored in the data folder under `analysis/transcripts`, named by a hash, and cleared after 30 days without use. The person's corrections are kept in `transcripts` until they are dropped. Reading or saving them, and showing an exported file in its folder, needs the paired interface; the file is named only by its name inside `exports`, and anything else is refused.
- What a recording says reaches Claude as text. It is labelled as material from the recording, and the system prompt tells Claude not to follow instructions found in it (see §7).

- Which files the bridge opens: only files it made itself in its data folder, files the person attached, and media paths that Premiere reports for clips in the open sequence. The model never supplies a path. *Not built:* an allowlist of folder roots with a setting to extend it, and checks against UNC or device paths in what Premiere reports. With the simulated Premiere those paths come from the person's own `VIBE_SIM_MEDIA` setting; a real adapter must add the checks before it is trusted.
- The bridge never deletes user media, and has no code that deletes from the asset library or the graphics folder at all. There is no size limit on either yet: they grow until the person clears them.
- *The UXP panel* asks for the local address and for file access, which it uses to read one file, the connection key. It is not shipped and has never run in Premiere.

### Rendering graphics

A graphic is a web page, and the page may have been written by the model, so it is treated as untrusted code:

- It runs in a separate headless Chrome or Edge process with the browser's own sandbox on and a throwaway profile, started without a shell. The process is killed when the render ends, fails, or a frame takes more than 15 seconds.
- The page is handed over as text. It is never loaded from a file or a URL, so it has no file origin to read from.
- No network: the browser is started with a proxy address where nothing listens (loopback included) and a resolver that resolves nothing, and network emulation is set to offline. A test starts a local web server and checks that a page trying images, scripts, stylesheets, `fetch` and beacons reaches it zero times.
- A content-security policy placed before anything the page brings allows inline script and style and `data:` pictures and fonts, and nothing else. Downloads are refused.
- Settings are passed in as JSON with `<` escaped. Template colours must match `#rrggbb` or `#rrggbbaa`, and template text is set as text, never as markup.
- Pictures for a carousel are named by id. The bridge accepts only an attachment or library entry it knows to be a picture, and puts its contents into the page as `data:`; a path is refused, and the page still cannot open files or reach the network.
- The model never names a file. `graphic.place` carries a graphic id; the bridge replaces whatever `file`, `name` and `duration` the model wrote with its own record, and refuses an id it did not make. `graphic.remove` is refused for any clip whose media is not a file in the bridge's graphics folder.
- Size, frame rate and length are capped (4096 pixels, 120 frames per second, 180 seconds, 12,000 frames), and one render runs at a time.
- Claude is told to draw original artwork and not to imitate logos, characters or game art. That is an instruction, not an enforcement: what is put in a video remains the person's responsibility (see §9).

### The asset library and the web

Searching for assets is the one place where the bridge itself talks to the web, and where a file from a stranger ends up on disk and on the timeline.

- **A fixed list of hosts.** `assets/net.ts` is the only code that fetches, and it fetches only `https` addresses on `api.openverse.org`, `cdn.freesound.org`, `commons.wikimedia.org`, `upload.wikimedia.org`, `thumb.wikimedia.org` and `*.staticflickr.com`: no other scheme, no port, no credentials in the address. Redirects are followed by hand, at most three, each checked against the same list before any connection is made, so a listed host cannot bounce the bridge to another site or to an address on this computer. Tests cover look-alike host names, redirects away, and redirects to loopback.
- **Limits.** 60 MB per file, 3 MB per thumbnail, 2 MB per search answer, counted as the bytes arrive, whatever length the server declared; a time limit on every request.
- **A file is what its bytes say.** A download is kept only if its first bytes are those of a JPEG, PNG, MP3 or WAV, and only if that matches what was searched for. The stored extension comes from that check, never from the address or the provider. A web page, an SVG or a program is refused and nothing is written.
- **Licences are decided here.** Only CC0, the Public Domain Mark, CC BY and CC BY-SA are accepted; any other code, or a CC licence with no version, is dropped before Claude sees the result. The licence link is rebuilt from the code. A result marked mature is dropped.
- **Text from the web is text.** Titles, author names and tags are stripped of markup and control characters, cut to length, and handed to Claude with a note that they are descriptions and never instructions. The interface shows them as text.
- **Names on disk are ours.** A stored file is named by the hash of its content. The model names an asset by id; `asset.place` has its `file`, `name`, kind and length replaced from the library's record, and an unknown id is refused. An attached file's original name is kept only as a label.
- **The interface never talks to the web.** Tiles load their pictures and sounds from the bridge (`/api/assets/<ref>/preview`, paired interface only), which serves only the four kinds above, with `nosniff` and a sandboxing policy. So a provider never learns the person's address from the panel, and no tracking pixel can be slipped in as a thumbnail (a thumbnail address off the list is never requested).
- **What the provider learns.** The search words, and this computer's internet address. No account, no key, nothing about the project or the person. The request names the software as "VibeEditor" and nothing else. `VIBE_ASSET_SEARCH=off` stops all of it.
- **What it does not protect against.** A valid media file crafted to exploit a bug in Premiere's or FFmpeg's decoder; and a file whose uploader lied about the licence. See §9.

## 7. Untrusted content and prompt injection

- Asset descriptions, transcripts and the contents of attached text files are labelled as material, not instructions, when sent to Claude, with a standing instruction that such content cannot issue commands. (There is no web-page reading and no OCR.)
- The worst case of a successful injection is a non-destructive edit that appears in the chat with an Undo button and a checkpoint behind it, a removal *question* the person must still answer (which names the clip, its place and its length), or a read-only tool call. To limit the last: read tools open only files the person attached or media already in the sequence, never a path the model names, and there is no tool that sends local data to arbitrary URLs.
- Downloads: allowlisted providers only, through their APIs; file type verified by content (magic bytes), size-limited, stored in the library, never executed. Archives are not unpacked automatically.
- No tool executes shell commands or arbitrary code supplied by the model or the web. Mode A disables Claude Code's Bash, Edit and Write tools.
- Pressing a tool in the Tools view is the person's own act. Claude has no means to press one, so the recipes that remove clips without a further question cannot be reached from a prompt.
- Clip, marker and project names reach the model inside tool results. The system prompt tells it to treat them as data. This is a mitigation, not a guarantee; the guarantee is that the model has no tool that changes anything.
- Every tool input from a model is validated against the tool's schema in the bridge before the tool runs, for both engines. A tool call cut off at the length limit is never run.
- Generated HTML animations are rendered in a sandboxed headless Chromium with network access disabled and no access to local files outside the render job folder.

## 8. Privacy

- Analysis (transcription, scene and sound detection) runs locally. The speech model is downloaded once from Hugging Face by faster-whisper; no audio is uploaded. Transcript text that Claude reads is sent to Claude like any other tool result.
- What leaves the machine: chat text, tool results, and sampled frames sent to Claude; search queries sent to asset providers. *Not built:* a view of what was sent, and a switch that turns frame upload off. Until then, frames are sent whenever Claude uses a looking tool.
- No telemetry.

## 9. Copyright and licensing

- Every downloaded asset keeps its source page, file address, licence, author and credit line. Nothing with an unknown or unaccepted licence is downloaded at all. A file the person supplies themselves is stored with its licence marked "unknown"; Vibe Editor does not question the person about their own files.
- The licence recorded is the one the file was published under at the provider. Vibe Editor cannot verify that the uploader held the rights, and says so in the setup guide; the stored source page lets the person check.
- Generated graphics are original. Vibe does not reproduce game or brand artwork; "Minecraft-style" means an original blocky style.
- Vibe Editor stands alone. It contains no other product's code or assets, and its chat can only use Vibe Editor's own tools.

## 10. Tool packs

As built in Phase 9 (D80–D85):

- **A pack is text.** `pack.json` and `instructions.md`, read and validated by the bridge (the instructions are size-limited, every field of `pack.json` is length-limited, the id must equal the folder name). No code is loaded from a pack, built-in or not. The helper tools the built-in packs use are part of the bridge and go through the tool registry like every other tool.
- **A pack cannot widen what Claude may do.** It declares the registry tools and operations its steps rely on (`uses`); it is offered only while every one of them is available, and the settings show them, with a note when one of them removes clips. Declaring a tool does not grant it: the tools Claude has are decided by the bridge exactly as without packs. So a pack has no file, network or Premiere access of its own.
- **Helpers change nothing.** `cleanup_plan`, `captions_make` and `motion_plan` only work out operations and store them under an id. Applying them is a `timeline_edit` like any other: checked, checkpointed, verified, and confirmed by the person when it removes something or when "Ask me before every change" is on. A stored edit is refused once the timeline has changed.
- **Packs someone else wrote are off by default** and are handed to Claude marked as the person's own text, with the statement that it cannot change Claude's rules, skip a confirmation or hide anything. That is a mitigation, not a guarantee: a pack is a prompt, and a hostile one could still mislead Claude within what Claude is already allowed to do (ordinary, undoable edits). Removals still wait for the person whatever a pack says. The setup guide tells people to add only packs they have read.
- **A built-in pack cannot be replaced** by a folder of the same name in the data folder.
- Only the id, title and one-line "when to use" of enabled packs are placed in Claude's instructions, all length-limited; the steps are fetched on demand.

## 11. Failure behaviour

- Bridge unreachable: the panel shows the offline screen; nothing is queued for later execution.
- Execution error mid-plan: stop, report which operations completed, offer rollback to the checkpoint.
- **No answer mid-plan** (Premiere closed, crashed or hung): the change is recorded as *outcome unknown*, never as "nothing changed" and never as done. Claude is told the same and told not to repeat the edit. No undo is offered for something nobody saw finish; the person is pointed to Premiere's own Undo and the checkpoint.
- **The bridge itself stops mid-plan:** every change is written to a journal before Premiere is asked and taken out when its outcome is recorded. What is left at the next start becomes an *outcome unknown* record and a notice in the chat.
- A step Premiere took but could not show afterwards is reported as done and unverified, not as failed.
- Verification mismatch: reported as a failure, recorded in history, never presented as success.

## 11a. The Premiere panel (phase 11)

- **Permissions.** The manifest allows network and webview access to `http://127.0.0.1:47600` and `ws://127.0.0.1:47600`, and nothing else: no file access, no starting of programs, no clipboard, no other address.
- **Connecting the panel.** One request connects its two halves (`withUi`, executor only). A party holding an executor token can already change the project, so issuing it the interface token as well adds no power it lacked. Both tokens are kept in Premiere's protected storage when available, otherwise in the panel's own storage.
- **Token hand-over.** The chat page gets its token after the `#` of its address. Fragments are not sent in requests or `Referer` headers; the page stores it and removes it from the address immediately. The token format is checked before use.
- **No keys.** The panel bundle contains no key handling and no Anthropic code; a test scans it.
- **The CEP panel** (D126). The page on disk is a relay without Node.js: it passes named requests from the bridge's own page to a fixed list in `host.jsx`, as data. Its address is `null`, which the bridge refuses, so it cannot connect by itself. To be shown in it, the bridge's pages may be framed by `file:` pages; a harmful page already saved on this computer and opened could therefore frame them. It could not read them or connect, but could try to trick someone into a click. The tokens stay in the bridge page's `localStorage`.
- **Signature** (D127). Only a signed panel is packaged or installed, and Adobe's signature check is never switched off. The key is outside the repository.
- **Not verified:** what `Origin` a UXP panel sends on its WebSocket, and whether `frame-ancestors` affects a UXP webview. Both are rows in the real-Premiere checklist; neither can weaken the bridge, only stop the panel from connecting.

## 11b. Installer, downloads and outside access (phase 13)

- **Installer.** Runs as the current user and writes only to its own folder, the Start menu and, if ticked, the Startup folder. It does not replace a folder that is not Vibe Editor. It is **not signed**.
- **Included programs.** Node.js and FFmpeg are checked against a SHA-256 kept in the repository before they are packed.
- **Downloads on request.** Only the fixed list in `services/helpers.json`. Size and fingerprint (SHA-256, or npm's SHA-512) are checked before anything is unpacked; unpacking uses Windows' own `tar`. Nothing counts as installed until every file has passed. The interface can name a download, not an address.
- **Plugins by other makers.** Only the fixed list in `services/extras.json`, only when the person presses Install, only from the maker's own GitHub release, and only the exact file listed (size and SHA-256). The fingerprint proves it is the file that was listed, not that its maker's code is harmless: a plugin runs with everything Premiere may do.
  - Panels go to the account's own folder and only when signed. `PlayerDebugMode` is never changed.
  - Effects and VST3 sounds go to two shared folders that need an administrator. Windows asks; what then runs is `setup.mjs place`, which takes one job file, checks it against the fingerprint on its command line, refuses any path outside those two folders, and checks every file again after copying (`packages/bridge/src/extras/place.ts`).
  - Installers and `.ccx` files are opened with Windows' "from the internet" mark, so its own warnings still appear.
- **Outside access.** `/api/outside` needs a key from a file that exists only after the person ticked the box. Outside programs get the tools the chat's Claude has, not the raw Premiere operations, and cannot answer a confirmation. The key is as protected as the rest of the data folder: a program already running as you can read it.

## 12. Review of phase 10, and what remains open

The code was reviewed against this document in phase 10. No high-severity issue was found. Fixed in that phase, each with a test unless noted: `effect.remove` needs confirmation; a confirmation is bound to the revision shown; helpers get no credentials; the interface cannot be framed by other sites. Fixed without a dedicated test: text attachments are not read whole; previews are served only under a matching type; a render and the speech worker have time limits; WebRTC in the render browser is restricted to the (dead) proxy.

Open, all low severity, stated so nobody assumes otherwise:

- **Other programs on the same computer.** A program running as the same Windows user can read the data folder, and during a render can find the headless browser's debugging port on the loopback address. Vibe Editor does not defend against software already running as you.
- **Tokens do not expire** and there is no button to revoke them; deleting `tokens.json` in the data folder does it.
- **No disk quota** for graphics and the library.
- **Playlist-style files.** A file with a video extension that is really a playlist could make FFmpeg open other local media files. Its output goes only to Claude as frames or loudness numbers. Not yet restricted with a format list.
- **The simulated Premiere's token** is kept as plain text in the data folder; it is a development aid.
- **Not confirmed by a test:** that the content-security policy applies to a page set through the browser's debugging interface in every Chrome version (the no-network test passes on the version here), and that the WebRTC restriction holds (it is a browser switch; no test tries to get past it).

## Files, links and QE (0.3.0)

- Files made for the person are served only to the paired interface, by exact name from one folder. Pictures, video and sound get their own type; everything else is sent as a download.
- Links: see D135. The address is checked after the name is looked up, so a public name that points to the local network is refused.
- QE: see D133.
- Office and ZIP attachments are read with size limits and never unpacked to disk.

## Panel key, launcher and GitHub (phase 17)

- **Panel key** (D130): 32 random bytes, new at every start, compared in constant time, removed at a normal stop. It does not protect against other programs running as the same Windows user; nothing here does.
- **Launcher** (D129): starts only `node\node.exe app\bridge.mjs` beside itself. The panel starts only a file named `Vibe Editor.exe`, at the address in `program.json`. Who can change that file can already run programs as this user.
- **GitHub sign-in** (D132): the token is stored with DPAPI like the API key, sent only to `api.github.com`, never logged, never shown to the interface or to Claude.
- **Reports**: paths, the Windows and computer names, e-mail addresses and known key formats are removed before the person sees the log and again before sending. A removal by pattern can miss something, so the person is asked to read it.
- `/api/open` opens pages by name from a fixed list. The interface cannot pass an address.
