# Vibe Editor user guide

Vibe Editor is an assistant you talk to. You say what you want done to your Premiere Pro timeline, and Claude does it, shows you what it did, and lets you undo it.

> **Before anything else.** Cutting, movement, cross dissolves, text, picture and music search and export have worked in Premiere Pro 26.5.1. Much of the rest has only been run against a *simulated* Premiere Pro: a stand-in timeline that lives in memory. Work on a copy of your project. See [Compatibility](COMPATIBILITY.md).

> **The version with the Premiere panel** (`…-with-panel-setup.exe`) works differently from sections 1 and 2. Open Premiere, then **Window > Extensions > Vibe Editor**. The panel starts Vibe Editor itself: there is no black window and no code, and it stops when Premiere closes. *Vibe Editor* in the Start menu or on the desktop is a help window that shows what is ready. The panel's **About** page has the project's links, *Suggestion or comment* and *Report a problem*. [Arabic guide](START_HERE.ar.md)

## 1. Install

You need 64-bit Windows 10 or 11. Everything else is included.

1. Double-click `VibeEditor-<version>-setup.exe`. Windows may warn about an unknown publisher, because the installer is not signed yet: choose **More info** > **Run anyway**.
2. Click through the pages. Two boxes are optional and start empty:
   - **Start Vibe Editor when I sign in.**
   - **Let my own Claude Code use Vibe Editor's tools.** Only shown if Claude Code is installed. See section 3.

It installs for your Windows account only, never asks for administrator rights, downloads nothing, and changes nothing in Premiere. To update, run the newer installer; your chats and settings stay.

If you prefer not to install, unzip `VibeEditor-<version>-portable.zip` and double-click **Start Vibe Editor.cmd**.

### What your computer has

Settings > **This computer** lists what Vibe Editor found and what is missing, and how far Premiere is from being ready. One extra is downloaded only if you press its button:

| Download | Size | What you get with it |
|---|---|---|
| Speech recognition | 591 MB | captions, cutting pauses by what was said, finding a sentence |

You can remove it in the same place. Titles, captions and other graphics need Chrome or Edge.

## 2. Start it

- **Start Menu > Vibe Editor**, or
- **Try without Premiere.cmd** in the install folder, to use the simulated timeline.

A black window opens and stays open: that is Vibe Editor running. Your browser opens the chat. It connects by itself; there is no code to type.

Close the black window to stop Vibe Editor.

## 3. Choose how Claude is reached

For the chat, press the **Claude** button at the top.

- **Claude Code in the chat** is not in the published version, until Anthropic has confirmed that it may be ([why](ANTHROPIC_TERMS.md)). In a copy you build for yourself with `pnpm package --with-panel --own-claude-code` it uses your own Claude plan through the Claude Code program. Press the **Claude** button at the top to choose it, its model, or your language. It shows your plan. If it says you are not signed in, press **Sign in to Claude** and finish in the window that opens.
- **Claude API**: you pay Anthropic per use. Paste an Anthropic API key into the same small window. It is stored encrypted for your Windows account, on your computer only. The chat only ever shows its last four characters.

Vibe Editor never changes from one to the other by itself.

**Your own Claude Code using Vibe Editor.** If you ticked the box during install, you can open Claude Code as you usually do and ask it to edit your timeline. Vibe Editor must be running. Anything that removes a clip still waits for your **Do it** in Vibe Editor's chat. To turn this off, run the installer again without the tick.

## 4. Ask for things

Type what you want, in your own words. Examples that work on the simulated timeline:

- "Move the reaction cam to 10 seconds."
- "Zoom in slowly on the first clip."
- "Add a title that says Welcome at the start, three seconds long."
- "Cut out the pauses." (needs speech to text)
- "Add captions." (needs speech to text and Chrome or Edge)
- "Add captions, one big word at a time, in yellow."
- "Open the transcript of this clip so I can correct it."
- "Save subtitles as an SRT file."
- "Cut the pauses by speech, there is noise in the background."
- "Cut out the sentence where I say the wrong number."
- "Clean the sound of this clip."
- "Write YouTube chapters for this video."
- "Find a rain sound and put it under the intro."
- "Flash white on every cut in the first ten seconds."
- "Give the night scene a cold, dark mood."
- "Make a neon sign that says Open Late."
- "Make a turning ring from these pictures." (attach the pictures first)
- "Show me the safe zones." Ask Claude to take them off again before you export.

**Correct the transcript before you make captions.** Names and numbers are often misheard. Change the lines in the chat and press **Save corrections**. Captions already on the timeline stay as they are; ask Claude to make them again. Captions are Premiere's own text: a caption track, or one text clip for each line when you want a style and movement. *One big word*, *Highlighted word* and *Filling line* make one text clip for every word, so to correct a word in those, correct the transcript and make the captions again. *Highlighted word* and *Filling line* need one word in its own colour, which did not show in Premiere Pro 26.5.1, so they may look like plain captions.

**Titles and other text are Premiere text.** Click one on the timeline and change its words, font, size, colour or place as you would with a text you typed yourself. Its movement is keyframes in Effect Controls. Claude makes a finished clip, which you cannot change in Premiere, only after asking you. This needs the CEP panel, and the *Basic Title* template that comes with Premiere.

**Listen to cleaned sound before you export.** Claude cannot hear whether a voice became dull. The original stays on the timeline, switched off.

These graphics lie on top of your video. They can tint it, hide it or decorate it, but they cannot change it. For a true negative, a blur or a color change, Claude uses one of Premiere's effects or makes a new file. Moods and old-TV effects over the whole picture make large files, about 50 MB for each second in full HD, so use them on the part that needs them.

**Flashing can trigger seizures** in people with photosensitive epilepsy. Claude warns you when one graphic flashes more than three times in a second. It does not check your footage, or graphics on top of each other.

You can attach pictures, video, sound, text, Word, Excel, PowerPoint and ZIP files with the paper-clip.

**Ask for files.** "Write the script as a Word file", "Make a thumbnail", "Turn this clip into a GIF", "Give me the sound as MP3", "Blur the number plate in this part", "Make a whoosh". The file appears in the chat with a preview and a button that shows it in its folder. Your originals are never changed.

**Let Vibe Editor ask you.** Switch on *Let Vibe Editor ask you, to understand your idea better* in the settings. Before an edit, a card appears with a few questions. Press an answer or write your own, then **Send answers**. **Choose for me** leaves it to Claude.

**Full control of Premiere.** Some things (speed, effects, transitions, tracks) are only possible through a part of Premiere that Adobe does not document. Vibe Editor checks each result and tells you when Premiere did not do it. If Premiere misbehaves, switch this off in the settings.

**Links.** Paste a link and Claude can read the page, or fetch a picture or sound from it. It opens only links you wrote, and takes no video from video sites. Whether you may use what is behind a link is for you to check.

While Claude works you see a small "working" line. When it has changed the timeline, a line appears in the chat naming the change, with an **Undo** button.

You can write in any language; Claude answers in the one you use.

**Everything is asked for in the chat.**

**Language.** Open the settings and choose under **Language**. Translations are drafts until a speaker has checked them; `docs/TRANSLATING.md` in the source code says how to correct one.

### Plugins

The **Plugins** page lists free plugins and packs for Premiere by other makers. Press **Install**: a bar shows the download, then the files go where Premiere looks for them. Restart Premiere afterwards. **Installed** and **Not installed** at the top show what you have; **Remove** takes one away again. Who made each one is in [PLUGIN_CREDITS.md](PLUGIN_CREDITS.md).

- Video effects and sound plugins go to folders that Windows protects, so Windows asks for permission.
- Overlays and sounds go to `Videos\Vibe Editor packs`. Ask Claude to use them, or drag them from there. Projects that use them need those files to stay.
- A few open their maker's own installer, and a few need Adobe's Creative Cloud app. The page says which.
- Claude can use installed effects, templates, overlays and sounds. It cannot press buttons in another maker's panel, and it cannot choose a colour look for you.

## 5. What Claude may do without asking

- **Ordinary edits** (moving, trimming, renaming, adding graphics, effects, markers) are applied straight away. Before each one, a copy of the sequence is saved in the project as a checkpoint.
- **Anything that removes a clip, or takes an effect off a clip, waits for you.** A card appears in the chat listing the steps, with **Do it** and **Cancel**. Nothing is removed until you press Do it. If the timeline changes while the card is open, the steps are worked out again and you answer the new list.
- If you would rather approve *everything*, switch on **Ask me before every change** in the settings.

## 6. Undo and restore

- **Undo** on a change puts that change back, step by step.
- A change that cannot be undone step by step (a removal, a cut) shows **Restore** instead: it brings back the copy of the sequence saved just before the change.
- Premiere's own Undo (Ctrl+Z) also works.

## 7. If something goes wrong in the middle

- **"Not applied"**: Premiere refused the change before it started. Nothing changed.
- **"Applied 2 of 5 steps"**: it stopped part-way. The chat says which steps ran. Use Undo or Restore.
- **"Interrupted: check the timeline"**: Premiere stopped answering, or Vibe Editor itself was closed, while a change was running. Nobody knows how far it got. Look at the timeline; if it changed, use Ctrl+Z in Premiere, or open the copy of the sequence named "… · checkpoint · …" in the project. Vibe Editor tells you this again the next time it starts, so it is never silently forgotten.

## 8. Workflows

Settings > **Workflows** lists ready-made recipes: cut pauses, captions, sound cleaning, YouTube chapters, zooms and fades, mark the beats, find the highlights. Each has a switch, and a note when it cannot run on your computer (for example "needs speech to text"). Switch one off and Claude stops using it.

## 9. Long timelines

On a timeline with more than about 400 clips, Claude reads a stretch at a time, starting around the playhead, and reads further when it needs to. Tell it where to look ("in the last five minutes…") and it gets there faster.

## 10. What leaves your computer

- What you type, what Claude reads from the timeline, frames it looks at and transcript text it reads go to Claude (Anthropic), through the engine you chose.
- Searches for pictures and sounds go to Openverse, and for video to Wikimedia Commons. A link you paste is opened from your computer. Set `VIBE_ASSET_SEARCH=off` to keep this off.
- Speech to text runs on your computer. Its parts are downloaded once, from python.org, pypi.org and huggingface.co, when you press the button.
- There is no telemetry.

## 11. Where your things are

`%LOCALAPPDATA%\VibeEditor`: chats' attachments, history of changes, graphics, the asset library, your transcript corrections (`transcripts`), subtitle files (`exports`), settings, logs. "Try without Premiere" uses `%LOCALAPPDATA%\VibeEditor-demo` so the two never mix.

## 12. Remove it

Windows Settings > Apps > Installed apps > **Vibe Editor** > Uninstall. It removes the program, its downloads and the entry in Claude Code. Then it asks whether to delete your chats, settings, graphics and library as well; if you are not sure, choose **No**.

## 13. What it cannot do yet

- Work on a real Premiere Pro project (see the note at the top).
- Everything in [the list of limits](LIMITS.ar.md) (in Arabic) that is not marked done.
- Anything in other applications: Vibe Editor only ever works in Premiere Pro.

Problems? See [Troubleshooting](TROUBLESHOOTING.md).
