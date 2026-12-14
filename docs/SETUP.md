# Setup and installation

Vibe Editor is in early development. These instructions set up a development copy. To just use Vibe Editor, take the installer instead: see the [user guide](USER_GUIDE.md).

## 1. Install the prerequisites

| Tool | Version | Check |
|---|---|---|
| Node.js | 22.18 or newer | `node -v` |
| pnpm | 12 or newer | `pnpm -v` (install with `npm install -g pnpm`) |
| Git | any recent | `git --version` |
| FFmpeg | 6 or newer, on `PATH` | `ffmpeg -version` |
| Chrome or Edge (for graphics) | any recent | already on most PCs |
| Python (optional, for speech to text) | 3.10 or newer, with faster-whisper | `python -c "import faster_whisper"` |

## 2. Get the code and build

```powershell
git clone <repository url>
cd vibe-editor
pnpm install
pnpm test
```

All tests should pass. They do not need Premiere or a Claude account.

## 3. Run without Premiere (simulated)

```powershell
pnpm dev
```

1. Wait for the line `Vibe Bridge running at http://127.0.0.1:47600/ui/`.
2. Open that address in a browser.
3. The page connects by itself: use the link with `#key=` that the terminal prints.

The interface shows **Simulated Premiere**. This mode is for developing the bridge and interface; it does not read or edit any real project. Data is kept in `.vibe-data` inside the repository folder; delete that folder to reset.

## Choosing an AI engine

Click the engine name at the top right of Vibe Editor. There are two engines; both use the same tools and the same safety rules, and you can switch at any time.

- **Claude API** (optional). Needs your own API key from the [Anthropic Console](https://platform.claude.com). Choose it, paste the key under *Anthropic API key* and press *Save key*. Requests are billed to your Anthropic account. The key is stored encrypted for your Windows account in the data folder; it is not kept in the interface, the plugin or the project. Vibe Editor never changes to this by itself, also not when a key is saved.
- **Claude Code** (default). Runs the Claude Code installed on your computer ([how to install it](https://code.claude.com/docs/en/setup)) with your own Claude plan. The window under the Claude button shows how it is signed in, for example "Signed in with your Claude plan (Max)". If it is signed out, press **Sign in to Claude**: Claude Code opens its own window and you sign in there. If an API key or something else would be used instead of your plan, Vibe Editor sends nothing and says what it is. If Claude Code is installed but not found, set `VIBE_CLAUDE_CODE_PATH` in `.env`. Conversations with this engine are also saved by Claude Code itself, in its usual folder in your user profile. Before giving a build to other people, read [ANTHROPIC_TERMS.md](ANTHROPIC_TERMS.md).

Then type what you want in the chat. Claude reads the open sequence and makes the edit; each change appears as a line with an **Undo** button. Before removing anything Claude asks, and you answer with **Do it** or **Cancel**. If you would rather confirm every change, turn on **Ask me before every change** in the same settings sheet.

You can attach pictures, video, audio and text with the **+** button, by pasting, or by dropping files on the window (up to 10 files of 200 MB each per message). To open video and audio the bridge needs FFmpeg; if it is installed somewhere unusual, set `VIBE_FFMPEG_PATH` in `.env`.

### Graphics

Claude can make animated graphics (a counter, a title, a lower third, captions, a burst, or something it draws itself) and put them on the timeline. They are drawn on your computer by Chrome or Edge running invisibly, and saved as video with a transparent background. Nothing to install if you have FFmpeg and either browser. The bridge log says `graphics.renderer` with `available: true` when it is working. If your browser is installed somewhere unusual, set `VIBE_BROWSER_PATH` in `.env`.

Each graphic is kept in the `graphics` folder inside the data folder. The bridge never deletes them, because a project that uses a graphic points at its file. They are large (roughly 2 to 8 MB per second at 1080p), so clear out the ones you no longer use yourself.

### Pictures, sounds and music

Ask Claude for a sound effect, music or a picture and it searches two places: your own asset library, and [Openverse](https://openverse.org), a free index of openly licensed files. There is nothing to install and no account to make.

- Only files under CC0, public domain, CC BY or CC BY-SA are offered. Files marked "non-commercial" or "no derivatives" are never shown, because they do not suit most videos.
- What Claude finds appears in the chat as tiles. Pictures show a small version; sounds have a play button. Claude can see the pictures but cannot hear the sounds, so play them yourself before deciding.
- A file you choose is copied into the `library` folder inside the data folder, together with who made it and its licence. When a licence asks for credit, Claude gives you the line to paste into your video's description. Ask "what do I need to credit?" at any time.
- You can attach your own file and ask Claude to keep it in the library. Vibe Editor does not know the licence of your own files and does not ask.
- The words searched for are sent to openverse.org, and the chosen file is downloaded from the site that hosts it (Freesound, Flickr or Wikimedia). To keep searches on your own computer, set `VIBE_ASSET_SEARCH=off` in `.env`.
- Openverse limits how much one computer may search without an account (about 100 searches a minute and 1000 a day). If Claude reports "too many requests", wait a few minutes.

Vibe Editor records the licence each file was published under; it cannot promise that the person who uploaded a file had the right to. For anything that matters, open the source page (it is stored with the asset) and check.

### Workflows

A workflow is a recipe Claude follows for a common job, so that one sentence is enough: "cut out the pauses", "add captions", "punch in when I say the price", "mark the beats", "find the highlights". Five come with Vibe Editor. You do not have to name them; Claude picks one when your request matches.

To switch one off, click the engine name at the top of the chat and look under **Workflows**. A workflow marked "cannot run now" is missing something, and the line under it says what: captions, for example, need speech to text (below) and a browser for graphics (above).

**Adding your own.** Make a folder inside `packs` in the data folder (see "Where things are stored"), named with lower-case letters, for example `packs\my-intro`. Put two files in it:

- `pack.json`:
  ```json
  {
    "id": "my-intro",
    "title": "My intro",
    "description": "Adds my usual title and a fade at the start.",
    "whenToUse": "The person asks for their usual intro.",
    "version": "1.0.0",
    "uses": ["sequence.read", "graphic.create", "timeline.edit", "graphic.place"]
  }
  ```
- `instructions.md`: the steps, in plain words, as you would explain them to an assistant.

It appears under Workflows, switched off, marked "added by you". A pack is text only. It cannot run programs, and it cannot make Claude skip a confirmation: Claude is told the text came from you and not from Vibe Editor. Only add packs you wrote or have read.

### Speech to text (optional)

With this, Claude can read what is said in a recording and find where a word is spoken. It runs entirely on your computer.

```powershell
pip install -r services/analysis/requirements.txt
```

Restart the bridge afterwards. The bridge log says `speech.worker` with `available: true` when it is working. Notes:

- The first transcription downloads the speech model from Hugging Face (the default, `small`, is about 0.5 GB). Set `VIBE_WHISPER_MODEL` in `.env` for another size: `medium` and `large-v3` are more accurate and slower.
- With an NVIDIA graphics card it is many times faster. For that, also run `pip install nvidia-cublas-cu12 nvidia-cudnn-cu12`. Without them, or without such a card, it uses the processor automatically.
- If your Python is not the `python` on your `PATH`, set `VIBE_PYTHON_PATH`.
- In the simulated Premiere the clips have no footage. To give them some, set `VIBE_SIM_MEDIA` to `clip name=path` pairs separated by `;` before `pnpm dev`.

To check the Claude Code engine from a terminal without opening the interface (this uses your Claude plan):

```powershell
pnpm live "Move the reaction cam to 100 seconds"
```

## 4. Run inside Premiere Pro

> This path has not been verified yet: nothing here has been run in Premiere.

You need a licensed Premiere Pro 26.3 or newer.

**The CEP panel** comes with the test installer made by `pnpm package --with-panel`, which needs Adobe's signing command ([RELEASING.md](RELEASING.md), "Signing the panel"). `pnpm --filter @vibe/panel build:cep` only builds it, unsigned.

**The UXP panel** does more but needs the Creative Cloud Desktop app. `pnpm build:panel` makes `packages\panel\out\VibeEditor-<version>_PPRO.ccx`. How to install it and what to check is in [REAL_PREMIERE_CHECKLIST.md](REAL_PREMIERE_CHECKLIST.md).

## 5. Configuration (optional)

Copy `.env.example` to `.env` to change the port or data folder. If you change the port, also change it in `packages/panel/manifest.json`, because the plugin may only contact addresses listed there.

## Where things are stored

| What | Where |
|---|---|
| Bridge data in normal use | `%LOCALAPPDATA%\VibeEditor` |
| Bridge data under `pnpm dev` | `.vibe-data` in the repository |
| Logs | `logs\bridge.log` inside the data folder |
| Rendered graphics | `graphics\` inside the data folder, one folder per graphic |
| Asset library | `library\files\` inside the data folder, with `library\assets.json` listing each file's source and licence |
| Your own workflow packs | `packs\` inside the data folder, one folder per pack; which are switched on is in `packs.json` |
| Transcripts | `analysis\transcripts\` inside the data folder |
| Tokens | `tokens.json` inside the data folder (hashes only) |

## Uninstalling

From source: delete the repository folder and the data folder above. If you loaded the plugin, remove it in UXP Developer Tool. Vibe Editor installs nothing else and changes nothing in Premiere's own files.

Installed from a release: Windows Settings > Apps > Installed apps > Vibe Editor > Uninstall (see the [user guide](USER_GUIDE.md)).

## Building a release

```powershell
pnpm package
```

This writes `release\VibeEditor-<version>\`, `…-portable.zip` and, when Inno Setup 6 is installed, `…-setup.exe`. The first run downloads Node.js and FFmpeg into `.cache` and checks their fingerprints. The build stops if a dependency has a licence that has not been reviewed, if a personal path or key pattern is found in the output, or if the FFmpeg is not an LGPL build. It contains no Premiere panel unless you add `--with-panel`, which is only for testing. People who use the release need nothing else installed.
