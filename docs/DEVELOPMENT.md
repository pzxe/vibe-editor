# Developing Vibe Editor

For people who want to read, build or change the program. To install and use it, see the [README](../README.md).

## Project status

| Part | State |
|---|---|
| Shared protocol, local bridge (connecting, auth, logging) | Built |
| Interface: chat (attachments, engine switch, Stop, Undo, confirmation cards) | Built; checked in a browser |
| Simulated Premiere for development (in-memory project, imitated editing) | Built |
| Project read layer (live sync of tracks, clips, markers, selection) | Built on the simulated Premiere |
| Real Premiere panel (status, connecting, chat view) and the code that reads and edits a real project | Written; type-checked against Adobe's definitions; tested against a stand-in for Premiere's interface. **Never run in Premiere.** What has to be checked there: [docs/REAL_PREMIERE_CHECKLIST.md](REAL_PREMIERE_CHECKLIST.md) |
| UXP panel package (`.ccx`) | Built by `pnpm build:panel`. **Never installed; not part of the release** |
| CEP panel, for Premiere without the Creative Cloud app; needs the undocumented interface for effects and transitions | Written; tested in a browser against a stand-in for Premiere's script interface. **In Premiere 26.5.1 it has been seen to open; nothing more has been tested there** |
| Runs only with Premiere, without a window or a code; help window; About page with suggestions and reports to GitHub | Built. The start and stop were run with a stand-in for Premiere; sending was tested against a stand-in for GitHub. **Not yet tried from inside Premiere or against GitHub** |
| Interface in 22 languages, right-to-left included; Tools view with search | Built; every language opened in a browser. **All translations except English are drafts no speaker has checked** |
| Windows installer and portable zip (`pnpm package`), with Node.js and FFmpeg inside, downloads on request, and an uninstaller | Built. Installed, run, updated and removed on the development computer, in temporary folders. **Never tried on a clean computer. Not signed.** The normal build installs no Premiere panel; a separate test build (`--with-panel`) copies the signed CEP panel to the account's own panel folder. **Never tried with a real Premiere** |
| Your own Claude Code using Vibe Editor's tools (MCP) | Built. Registered and removed with the real `claude` command; tools called through the connector on the simulated Premiere. **Not yet used in a full Claude Code conversation** |
| When Premiere or Vibe Editor stops in the middle of a change | The change is recorded and shown as "outcome unknown", never as "nothing changed". Tested on the simulated Premiere |
| Long timelines | Read a stretch at a time above 400 clips; tested with generated timelines of up to 20,000 clips. **Never measured on a real project** |
| Execution pipeline: fifteen editing operations, checkpoints, verification, undo, rollback, confirmation before removals, history | Built on the simulated Premiere |
| Effects, settings, keyframes with easing, transitions, cutting a clip | Built on the simulated Premiere, whose effects are stand-ins. The code that reads the real effect list is **written but never run** |
| Editing real Premiere projects | CEP panel: cutting, keyframes, dissolves, text, placing files and export have worked in 26.5.1 ([checklist](REAL_PREMIERE_CHECKLIST.md)). UXP panel: **written, never run in Premiere** |
| Premiere check in Settings: nine steps from "installed" to "timeline can be edited", with the exact reason | Built. The first steps were run on a computer with Premiere 26.5.1; the steps that need the panel only on made-up answers |
| Integration test, the same for real and simulated Premiere (`pnpm test:premiere`) | Built. Passes on the simulated Premiere, with Claude Code. **Never run on the real one** |
| Chat with two engines (Claude API with your own key, or your installed Claude Code) | Built. Claude Code engine run live; **Claude API engine tested with recorded responses only**. 380 automated tests passing in total |
| Looking and listening (frames, overview grid, picture changes, silence, sudden sounds, through FFmpeg) | Built. Works on attachments and on timeline clips whose media file is known. The simulated Premiere reports files you give it (`VIBE_SIM_MEDIA`); the real adapter's code for this is **written but never run** |
| Speech to text and speech search (local, faster-whisper) | Built and run on this project's test recording, on GPU and CPU. Optional: without Python and faster-whisper the tools are simply not offered |
| Animated graphics (fifteen templates, or a page Claude writes; rendered to ProRes 4444 with alpha) | Built and run here, including live with Claude. Placing them works on the simulated Premiere. **Importing the file into real Premiere and how its transparency shows there have never been tried** |
| Asset library with licensed search (pictures and sounds from Openverse; CC0, public domain, CC BY, CC BY-SA only) | Built and run here, including live against the real service and with Claude. Placing works on the simulated Premiere. **Importing a library file into real Premiere has never been tried** |
| Workflow packs (cut pauses, captions, sound cleaning, YouTube chapters, zooms and fades, mark the beats, find highlights) with on/off switches in the settings | Built and run here, including live with Claude on generated test footage. **Never run on real footage or in real Premiere** |
| Export, project bins and sequences, caption tracks, templates, speed and reverse (0.3.0) | Built. Tested against stand-ins for Premiere's script interface. **Never run in Premiere** |

## Requirements

- Windows 10 or 11
- [Node.js](https://nodejs.org) 22.18 or newer (the project runs TypeScript directly)
- [pnpm](https://pnpm.io) 12 or newer
- [FFmpeg](https://ffmpeg.org) on your `PATH` (lets Claude look at video and audio; also generates test media). Without it the chat still works and Claude says it cannot open video or audio
- For graphics: Google Chrome or Microsoft Edge installed (used invisibly to draw the frames). Without one, Claude says graphics are not available
- Optional, for speech to text: [Python](https://www.python.org) 3.10 or newer with `faster-whisper` (`pip install -r services/analysis/requirements.txt`). An NVIDIA graphics card makes it much faster; it also runs on the processor
- To run inside Premiere: a licensed Adobe Premiere Pro **26.3 or newer**, with the CEP panel from the test installer, or the UXP panel through Creative Cloud Desktop

You do not need Premiere to work on the bridge or the interface; the simulated Premiere covers that.

## Quick start (no Premiere needed)

```powershell
git clone https://github.com/pzxe/vibe-editor.git
cd vibe-editor
pnpm install
pnpm test
pnpm dev
```

`pnpm dev` builds the interface, then starts the bridge and the simulated Premiere. Open the link it prints; it contains the key that connects the page.

## Commands

| Command | Does |
|---|---|
| `pnpm install` | install dependencies |
| `pnpm dev` | bridge + simulated Premiere, data in `./.vibe-data` |
| `pnpm test` | run all automated tests |
| `pnpm live "request" [file]` | one real request through your installed Claude Code on the simulated Premiere (uses your Claude plan) |
| `pnpm test:premiere` | the integration test on the **real** Premiere; add `--simulated`, `--check` or `--claude`. See [the checklist](REAL_PREMIERE_CHECKLIST.md) |
| `pnpm typecheck` | type-check every package |
| `pnpm build:ui` | build the interface into `packages/ui/dist` |
| `pnpm bridge` | run the bridge alone (data in `%LOCALAPPDATA%\VibeEditor`) |
| `pnpm build:panel` | build the UXP Premiere panel into `packages/panel/dist` and package it as `packages/panel/out/*.ccx` |
| `pnpm --filter @vibe/panel build:cep` | build the CEP panel, unsigned, into `packages/panel/dist-cep` |
| `pnpm fixtures` | generate small test media with FFmpeg |

## Repository layout

| Path | What it is |
|---|---|
| `packages/protocol` | message schemas and the reconnecting client shared by every part |
| `packages/bridge` | the local service: connecting, the chat, both Claude engines, the execution pipeline, attachments, history |
| `packages/ui` | the chat interface (React), served by the bridge |
| `packages/executor-core` | the Premiere adapter interface and the sync logic shared by real and simulated Premiere |
| `packages/mock-premiere` | simulated Premiere executor for development and tests |
| `packages/panel` | the Premiere UXP panel and the real-Premiere adapter |
| `tool-packs/` | the workflow packs that come with Vibe Editor: one folder each, a `pack.json` and an `instructions.md` |
| `docs/` | plan, architecture, API capabilities, compatibility, security, roadmap |
| `scripts/` | development launcher, fixture generator |

## Configuration

Everything works with defaults. To change the port or data folder, copy [.env.example](../.env.example) to `.env`. No credentials belong in that file or anywhere in the repository.

## Documentation

- [User guide](USER_GUIDE.md)
- [Suggestions and reports on GitHub, for the repository's owner](FEEDBACK.md)
- [Setup and installation](SETUP.md)
- [Compatibility matrix and testing strategy](COMPATIBILITY.md)
- [Troubleshooting](TROUBLESHOOTING.md)
- [Architecture](VIBE_ARCHITECTURE.md)
- [What the Premiere API can and cannot do](VIBE_API_CAPABILITIES.md) · [UXP or CEP](UXP_OR_CEP.md)
- [Claude subscription mode and Anthropic's terms](ANTHROPIC_TERMS.md)
- [Security design](VIBE_SECURITY.md) · [Reporting a vulnerability](../SECURITY.md)
- [Contributing](../CONTRIBUTING.md) · [Releases and versioning](RELEASING.md) · [Changelog](../CHANGELOG.md)
