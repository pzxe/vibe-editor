# Troubleshooting

## The panel in Premiere does not start Vibe Editor

- **"Vibe Editor is not installed"**: run the setup program again with the panel ticked. If you only unzipped it, double-click *Add panel to Premiere.cmd*; do it again after moving the folder.
- **It asks for a code**: an older Vibe Editor, or the one for development, is already running. Close its black window, wait ten seconds, and reopen the panel.
- **"Vibe Editor does not start"**: open *Vibe Editor* from the Start menu to see what is missing. The log is `%LOCALAPPDATA%\VibeEditor\logs\bridge.log`.

## Installing and building

**`pnpm install` fails with `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`**
Your pnpm is set to refuse packages published very recently, and a dependency has a brand-new release. Wait a day and retry, or pin that dependency to the previous version in the relevant `package.json`. Do not turn the protection off.

**`pnpm install` reports "Ignored build scripts: esbuild"**
The workspace already allows esbuild's install script in `pnpm-workspace.yaml`. If you see this, your pnpm is older than 12; update pnpm.

**`node` reports `Unknown file extension ".ts"` or a syntax error on a type annotation**
Node.js is older than 22.18. The project runs TypeScript files directly, which needs a recent Node.

**`pnpm fixtures` fails**
FFmpeg is not on your `PATH`. Run `ffmpeg -version` to check.

## Running the bridge

**Windows says "Windows protected your PC" or "unknown publisher".** The installer is not signed yet, so Windows cannot say who made it. If you downloaded it from the project's own release page, choose **More info** > **Run anyway**. If Smart App Control blocks it completely there is no such button; do not turn Smart App Control off for this.

**The installer says "Vibe Editor is running".** Close the black Vibe Editor window. If you let your own Claude Code use Vibe Editor, close those Claude Code sessions too: each one keeps a small part of Vibe Editor running.

**The installer says the folder "already contains something that is not Vibe Editor".** It was left alone. Choose an empty folder.

**A download in Settings > This computer fails.** "Not the expected one" means the file was damaged or changed on the way; nothing was installed. Try again later. If it says the download finished "but it does not run on this computer", install Microsoft's Visual C++ Redistributable (x64) from microsoft.com and try again.

**Claude Code says Vibe Editor is not running.** Start Vibe Editor from the Start menu. The tools appear in Claude Code a few seconds later.

**A change shows "Interrupted: check the timeline".** Premiere stopped answering, or Vibe Editor was closed, while the change was running. It may have been applied fully, partly or not at all. Look at the timeline. To put things back: Ctrl+Z in Premiere, or open the copy of the sequence named "… · checkpoint · …" in the project panel. Claude is told the same and will read the timeline again before doing anything else.

**Claude seems to see only part of a long timeline.** Above 400 clips it reads a stretch at a time, starting near the playhead. Move the playhead, or say where to look.

**"Port 47600 is already in use"**
Another bridge (or the spike server) is already running. Close its window, or find it with:
```powershell
netstat -ano | findstr :47600
```
To use a different port, set `VIBE_PORT` in `.env` and update `packages/panel/manifest.json` to match.

**The browser shows "The Vibe Editor interface has not been built yet"**
Run `pnpm build:ui`, then reload. `pnpm dev` does this automatically the first time.

**"That code is wrong or has expired"**
There are no codes any more. Update Vibe Editor and open it again.

**The page says "Open Vibe Editor again"**
The bridge no longer recognises this interface, usually because its data folder was deleted. Close the page and open Vibe Editor from Premiere or the Start menu: it connects by itself.

**"Bridge offline" banner**
The interface reconnects by itself every few seconds. If it stays offline, the bridge has stopped; start it again.

**A page on another website cannot reach the bridge**
That is intended. The bridge accepts connections only from itself and from programs on your computer that hold its token.

## Premiere Pro

**Which step is missing?**
Open Settings > **This computer**. Under *Premiere Pro* each step is listed with what was found: installed, version, running, panel added, panel connected, project open, sequence open, timeline readable, timeline editable. The first one with a cross is the one to fix; steps with a dash were not looked at because an earlier one is missing. A question mark means there was no clear answer.

**"The Vibe Editor panel has not been added to Premiere on this computer"**
The test version adds it: choose *Vibe Editor (add the panel to Premiere)* in the Start menu. The normal version has no panel yet. If you use the UXP panel instead, this step turns green once it is connected.

**The panel is not under Window › Extensions**
Restart Premiere after adding it. If it is still missing, the signature was not accepted: report it with your Premiere version. Do not switch on Adobe's debug mode for it; that lets every unsigned extension run in all your Adobe programs.

**"In this panel a clip can only be cut when nothing would be lost"**
The CEP panel cannot copy effects or animation to the second piece. Cut that clip with Premiere's razor.

**"Premiere reported a problem while reading"**
The panel is connected, but Premiere refused a question. Its own words follow. Press *Check again*; if it stays, copy the panel's Details log into a report.

**UXP Developer Tool is not in Creative Cloud Desktop**
Search the Apps list for "UXP Developer Tool". It requires a current Creative Cloud Desktop and a signed-in account. The UXP panel cannot be loaded for development without it.

**The plugin does not appear under Window › UXP Plugins**
Check that developer mode is enabled in Premiere (Settings › Plugins) and that Premiere was restarted afterwards. In UXP Developer Tool the plugin must show as *Loaded*. After changing `manifest.json`, use Unload then Load.

**The plugin loads but cannot reach the bridge**
The bridge must be running first. The plugin may only contact the addresses in its `manifest.json`; if you changed the port, change it there and rebuild.

**A feature is listed under "Not available in this version"**
Your Premiere version does not provide the API that feature needs. See the [compatibility matrix](COMPATIBILITY.md).

## Chat and AI engines

**"Claude API: not ready"**
No API key is saved. Add one in the small window under the Claude button at the top. If you saved one and it disappeared, the data folder was probably copied from another computer or Windows account: the key file can only be decrypted by the account that saved it. Save the key again.

**"Anthropic rejected the API key"**
The key is wrong, revoked, or belongs to an organisation without access. Create a new key in the Anthropic Console and save it in the small window under the Claude button.

**"Claude Code: not ready"**
Settings says why. *Not installed*: check that `claude --version` works in a terminal. If it is installed somewhere unusual, set `VIBE_CLAUDE_CODE_PATH` in `.env` to the full path of the program and restart the bridge.

**"Claude Code could not finish the reply" or a sign-in message**
Press the Claude button at the top, then **Sign in to Claude**, and finish in the window Claude Code opens. Vibe Editor looks again by itself for five minutes; after that press *Check again*.

**"Claude Code would not use your Claude plan but this: …"**
Something on your computer makes Claude Code use an API key, a token or a cloud provider, which would be billed elsewhere. Nothing was sent. Usually it is a Windows environment variable with the name shown in the message: remove it, restart Vibe Editor, and check again. If you want to pay with an API key, choose *Claude API* yourself.

**"Stopped before Claude ran: this Claude Code session contains things Vibe Editor did not put there"**
Claude Code started with extra tools (for example an account connector or a plugin). Vibe Editor refuses to run alongside them because they could change your project outside its checkpoints, checks and confirmation rules. Update Claude Code; if it persists, please report it with the names shown in the message.

**Claude says it is waiting for me, and nothing changed**
Scroll up to the card that asks "Go ahead with this?" and press **Do it** or **Cancel**. Claude asks before removing anything, and before every change when *Ask me before every change* is on. If the card says the timeline changed, ask again.

**Claude says it cannot open my video or audio**
The bridge did not find FFmpeg. Install it so that `ffmpeg -version` works in a terminal, or set `VIBE_FFMPEG_PATH` in `.env` to its folder, then restart the bridge.

**Claude cannot look at a clip that is on the timeline**
Expected for now: looking at a timeline clip needs the path of its media file, which is not reported yet. Attach the file in the chat instead.

**My attachments are gone**
Attached files are kept only for the current chat. They are deleted when you start a new chat or the bridge restarts. Your original files are never touched.

**Claude says graphics are not available**
It needs FFmpeg and Google Chrome or Microsoft Edge. The bridge log line `graphics.renderer` says whether both were found. If the browser is installed outside its usual folder, set `VIBE_BROWSER_PATH` in `.env` to its `chrome.exe` or `msedge.exe`, then restart the bridge.

**A graphic was not made**
The message says why. "The graphic's script failed" means a page Claude wrote had an error; ask it to try again. "Stopped responding" means a frame took more than 15 seconds to draw. Graphics can be at most 180 seconds long.

**The data folder is getting large**
Rendered graphics are kept in its `graphics` folder and are never deleted automatically. Delete the folders of graphics that no project uses any more. The asset library (`library\files`) is not cleaned up either; a file deleted from it by hand simply stops being listed.

**Claude finds no pictures or sounds, or says the web search did not work**
The search needs an internet connection and reaches only openverse.org. "Too many requests" means the free limit was reached; wait a few minutes. "Switched off on this computer" means `VIBE_ASSET_SEARCH=off` is set in `.env`. Short, plain search words work best ("door creak", not a whole sentence); Claude is told this, but you can suggest words yourself.

**A file was found but "was not kept"**
The download was not what it claimed to be (not a JPEG or PNG picture, or not an MP3 or WAV sound), came from a site outside the allowed list, or was larger than 60 MB. Pick another result.

**A tile shows "No preview"**
The small picture or the sound could not be fetched. The file may still be usable; ask Claude to add it and see.

**Claude says it cannot transcribe, or that speech recognition is not set up**
The bridge looks for `python` on your `PATH` (or `VIBE_PYTHON_PATH`) and checks that it can load faster-whisper. Run `python services/analysis/transcribe.py --check --input x`: it should print a line with `"event": "ready"`. If it prints an error, run `pip install -r services/analysis/requirements.txt` with that same Python, then restart the bridge. FFmpeg is needed too.

**Transcribing is slow**
It is running on the processor. The bridge log line `speech.transcribed` shows `device`. For an NVIDIA card install `nvidia-cublas-cu12` and `nvidia-cudnn-cu12` with pip. A smaller model (`VIBE_WHISPER_MODEL=base`) is faster and less accurate.

**A workflow in the settings says "cannot run now"**
The line under it names what is missing. "Premiere is not connected": start Premiere (or the simulator). "It is not set up on this computer": the workflow needs FFmpeg, speech to text, or a browser for graphics; see the setup guide. Claude can still do the job by hand with its ordinary tools where that is possible.

**My own workflow pack does not appear**
The folder name must equal the `id` in `pack.json` (lower-case letters, digits and dashes, starting with a letter), `version` must look like `1.0.0`, and `instructions.md` must exist, not be empty, and be under 20,000 characters. The bridge log has a `packs.unreadable` line saying which pack it left out. A folder with the same name as a built-in pack is ignored.

**"Cut out the pauses" cut the clip but removed nothing**
Removing waits for your yes: look for the question card in the chat. If you say no, the cuts stay (they change nothing you can see or hear); press Restore on the "Cut at the pauses" change to join the clip again.

**After cutting pauses, titles or music are out of place**
Only the tracks that hold the recording are closed up. Clips on other tracks and markers stay where they were, and Claude's reply lists which. Press Restore to go back, or ask for the pauses to be cut "leaving the gaps open".

**Claude says it is "still listening"**
A long recording takes a while. The work continues on its own; ask again in a moment. The result is kept, so it is only slow the first time.

## Getting more information

The bridge log is `logs\bridge.log` in the data folder (see [SETUP.md](SETUP.md)). Secrets are removed from it automatically, but read it before sharing it publicly in case it contains file names you consider private.
