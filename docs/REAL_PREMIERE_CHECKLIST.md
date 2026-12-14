# Real Premiere checklist

Status: **a few rows have been run, most have not.** The rows with a result were run in Premiere Pro 26.5.1 with the CEP panel on 2026-12-13 and 2026-12-14, on a project made for the test. Everything else has only met stand-ins for Premiere (`packages/panel/test/fake-premiere.ts` and `test/fake-extendscript.js`). This page is what a person with a **licensed Premiere Pro 26.3 or later** (a trial from Adobe counts) runs to find out what is true. A row without a pass must not be described as working in Premiere.

Do not use a project you care about. Make a new, empty project for this.

## What you need

- Windows 10 or 11, Premiere Pro 26.3 or later. For the UXP panel also Creative Cloud Desktop (signed in).
- Vibe Editor installed and running (see `docs/USER_GUIDE.md`).
- One of the two panels. Write down which one; a pass for one says nothing about the other.
  - **CEP:** `VibeEditor-<version>-with-panel-setup.exe`, made by `pnpm package --with-panel`.
  - **UXP:** `packages/panel/out/VibeEditor-<version>_PPRO.ccx`, made by `pnpm build:panel`.

## Installing the CEP panel

On 2026-12-13 the panel was signed, and the setup program added and removed it in a temporary folder; Adobe's signing command accepts the copied folder. That is not evidence about Premiere.

Run the setup program and leave *Add the panel to Premiere Pro* ticked. Restart Premiere, then **Window › Extensions › Vibe Editor**. Part D below belongs to this panel; rows A2–A8, B and C apply to it too, except C7, C10 and C14, which it does not offer.

## Installing the UXP panel

Either of Adobe's two documented ways:

1. Double-click the `.ccx`. Creative Cloud Desktop opens and warns that the plugin is not from the Marketplace; choose Install.
2. Or, in a terminal:

   ```powershell
   & "C:\Program Files\Common Files\Adobe\Adobe Desktop Common\RemoteComponents\UPI\UnifiedPluginInstallerAgent\UnifiedPluginInstallerAgent.exe" /install "C:\path\to\VibeEditor-0.2.0_PPRO.ccx"
   ```

Then in Premiere: **Window › UXP Plugins › Vibe Editor**.

Never copy files into Adobe's plugin folders by hand, and never switch Premiere into a debug mode to load it. If neither documented way works, record that as the result.

## The automatic part

With the panel installed, close Vibe Editor, make a **new** project named `vibe-editor-test`, put one clip on its timeline, and run:

```powershell
pnpm test:premiere --claude
```

Open the panel and type the code that is shown. It answers nine questions: Claude Code replies through your plan; it sees the tools; the panel is connected; the project, the sequence, and the tracks and clips are found; a title is placed; a clip is moved; everything is put back. It refuses to change any project whose name does not start with `vibe-editor-test`. `--check` only looks.

Results go to `test-results/`. Each file says **REAL PREMIERE** or **SIMULATED PREMIERE**. `pnpm test:premiere --simulated` runs the same test on the simulated Premiere; that only shows that the test works. A row below is marked passed only from a real run.

| Run | Result |
|---|---|
| Simulated, with Claude Code, 2026-12-13 | 9 of 9. **Not evidence about Premiere** |
| Real Premiere | **not run** |

## Part A — the panel itself

| # | Check | Expected | Result |
|---|---|---|---|
| A1 | The `.ccx` installs | Listed in Creative Cloud Desktop › Plugins | not run |
| A2 | The panel opens in Premiere | Status line, yellow notice, a message | not run |
| A3 | With Vibe Editor closed | "Start Vibe Editor"; connects by itself once it is started | not run |
| A4 | Connecting | The panel connects by itself; nothing asks for a code | not run |
| A5 | The bridge accepts the panel's connection | If the Details log says the connection is refused, note the `Origin` the panel sends (bridge log, `ws.upgrade_rejected`; it can be allowed with `VIBE_ALLOWED_ORIGINS`) | not run |
| A6 | The chat page loads inside the panel | Same chat as in a browser; typing works; an attached picture shows | not run |
| A7 | Close and reopen Premiere | Connects again without a code | not run |
| A8 | Header shows the real version | "Premiere 26.x", not "simulated" | not run |

## Part B — reading

Build a sequence with three clips on V1, their audio on A1, one clip on V2, a marker, a cross dissolve between two clips, and Gaussian Blur on one clip.

| # | Assumption in the code (`UNVERIFIED` in `adapter.ts`) | How to check | Result |
|---|---|---|---|
| B1 | With no project or sequence open the read returns "nothing open" instead of failing | Open the panel before opening a project | not run |
| B2 | `getTimebase()` is ticks per frame | Ask Claude "what is the frame rate?" | not run |
| B3 | Each clip's file path is reported | Ask Claude to look at a clip | not run |
| B4 | Effects and their settings are listed, in order, with Motion and Opacity first and marked as fixed | Ask "what effects are on the second clip?" | not run |
| B5 | The match names in `INTRINSIC` are right | Compare with B4's answer | not run |
| B6 | Transitions are listed as track items and land on the right clip edge | Ask about the dissolve | not run |
| B7 | Display names and match names of installed effects come back in the same order | Ask Claude to list a few effects by name | not run |
| B8 | Edits made by hand are noticed within about two seconds | Drag a clip; ask where it is | not run |
| B9 | Selection and sequence-switch events arrive | Select a clip; ask "what is selected?" | not run |
| B10 | Reading stays fast on a long timeline | Open a sequence with 1,000+ clips; note how long the first answer takes | not run |

## Part C — editing

Ask for each in the chat. After each: does the timeline match, does the reply say it was checked, and what does **Edit › Undo** say?

| # | Change | Assumption being tested | Result |
|---|---|---|---|
| C1 | Move a clip later, then earlier | A negative amount moves a clip earlier | not run |
| C2 | Move a clip to another track | Copy-then-remove in one step; effects survive; what happens to its linked audio | not run |
| C3 | Trim the start and the end of a clip | Set-start and set-end drag the edges; frames stay put | not run |
| C4 | Cut a clip in two | The copy-beyond-the-end method works; nothing is left after the end of the sequence; linked audio | not run |
| C5 | Remove a clip (confirm when asked) | Only that clip goes; the gap stays; its linked audio stays | not run |
| C6 | Disable, rename a clip; mute a track | — | not run |
| C7 | Add Gaussian Blur and set its amount | Effects are created by match name; a set value is read back the same | not run |
| C8 | Animate Scale from 100 to 120 over two seconds | Keyframe times are in source time; interpolation is applied | worked in 26.5.1 (2026-12-14, CEP panel): slow zoom on three clips and opacity fades at both ends played as asked, and Undo in the chat reported them undone |
| C9 | Remove the keyframes, then the effect | — | not run |
| C10 | Add and remove a cross dissolve at one end of a clip | Between two clips it takes in both, and lies on that side of the cut | worked in 26.5.1 (2026-12-14, CEP panel): between two clips it takes in both, at the cut and in the exported film. The earlier build failed here. Removing one was not tried |
| C11 | Place a rendered title on V2 | Import, the "Vibe Editor" bin, overwrite onto the track, length | not run |
| C12 | Place a sound; place a picture for 3 seconds | The unwanted half of an overwrite goes to an empty track; one past the last track makes a new track | not run |
| C13 | Add and remove a marker | — | not run |
| C14 | One undo step per change | Edit › Undo reads "Undo Vibe: …"; a cut shows two entries | not run |
| C15 | Checkpoint | A second sequence named "… · checkpoint · …" appears; the open sequence does not switch | not run |
| C16 | Roll back | A sequence named "… (restored)" opens; the edited one is still in the project | not run |
| C17 | Undo from the chat | The change is reversed and checked | not run |
| C18 | Mixed plan: "cut the pauses" on a short talking clip | Cuts plus removals, ids stay tracked through the plan | not run |

## Part D — only the CEP panel

| # | Assumption in the code (`UNVERIFIED` in `cep/host.jsx`) | How to check | Result |
|---|---|---|---|
| D1 | Premiere lists a self-signed panel without any debug setting | Window › Extensions › Vibe Editor is there and opens | opens, 26.5.1, 2026-12-13. **Not a proof of the signature:** Adobe's debug setting was already on on that computer |
| D2 | The browser inside Premiere shows the program's page in a frame and stays connected after a restart; copying text works | Chat, copy a chapter list | not run |
| D3 | What `getHostEnvironment` gives as version | The status line shows 26.x | not run |
| D4 | `move` takes a negative amount | C1 | not run |
| D5 | Setting `start` drags the edge; whether the in point follows | C3: the picture does not slip | not run |
| D6 | `overwriteClip` takes seconds | C11: the title lands at the right time | not run |
| D7 | `setInPoint` and `setOutPoint` of a project item, seconds or ticks; the marks are put back | Mark a clip in the project panel, cut it on the timeline, look at the marks | not run |
| D8 | A cut leaves nothing on other tracks, and linked sound stays where it was | C4 | not run |
| D9 | A copied sequence opens by itself or not; either way the edited one ends up open | C15 | not run |
| D10 | Keyframe times are in source time; types 0, 4 and 5 are linear, hold and bezier | C8 | not run |
| D11 | A colour setting is recognised and not offered as a number | Ask for the settings of Tint | not run |
| D12 | Looking for changes does not make Premiere stutter | Play a long timeline with the panel open | not run |
| D14 | The panel reads `program.json` and `panel-key.txt` and starts `Vibe Editor.exe` | With Vibe Editor closed, open the panel: it connects without a window or a code | not run |
| D15 | Vibe Editor stops when Premiere closes | Ten seconds after closing Premiere, no `node.exe` of Vibe Editor is in Task Manager | not run |
| D13 | Uninstalling takes the panel away | It is gone from Window › Extensions | not run |

### QE, the undocumented interface (D133)

All of it is our reading of how published panels use it. Each row: ask for it in the chat, look at the timeline, and compare with what Vibe Editor says. A row also passes when Premiere does nothing and Vibe Editor **says** it failed; note which.

| # | Check | Result |
|---|---|---|
| D16 | Effects and transitions are listed, for picture and sound; one of each is added and taken off | not run |
| D17 | Taking off one of two effects keeps the settings of the other | not run |
| D18 | Speed 200 %, 50 % and backwards: right length, and the next clip is not covered | not run |
| D19 | A clip with an effect is cut, and moved to another track; the effect stays | not run |
| D20 | Two tracks are added, one renamed, locked, unlocked and removed | not run |
| D21 | Play and stop | not run |
| D22 | A frame of the finished picture reaches Claude | worked in 26.5.1 (2026-12-14, CEP panel) |
| D23 | With *Full control of Premiere* off, none of these is offered | not run |

### Project, captions, templates, export

| # | Check | Result |
|---|---|---|
| D24 | Bins: create, move items into, rename; import a file into one | not run |
| D25 | Sequence: create empty and from clips, copy, open, rename, change to 1080 × 1920 | not run |
| D26 | In and out points are set and cleared | not run |
| D27 | Link and unlink picture and sound | not run |
| D28 | An SRT file becomes a caption track with editable text | not run |
| D29 | A `.mogrt` lands at the right time with the new text | not run |
| D30 | Export in H.264, and between the in and out points; the file plays and is in the chat | worked in 26.5.1 (2026-12-14, CEP panel): H.264 of a whole sequence, the file plays. Between in and out points was not tried |
| D31 | A text from the chat lands at the right time, length and place, with the right words, font, size and colour; in a horizontal and a vertical sequence | worked in 26.5.1 (2026-12-14, CEP panel): time, words, size and colour right in a horizontal sequence. Four texts of a long batch did not draw until they were placed again. A vertical sequence was not tried |
| D32 | Click that text: the words, font and place can be changed in Premiere's own panels | not run |
| D33 | Arabic text is joined and reads right to left | not run |
| D34 | Each way in and out (fade, pop, zoom, slides) plays, and its keyframes are in Effect Controls | fade, pop and slide up play in 26.5.1 (2026-12-14, CEP panel); zoom and the other slides were not tried |
| D35 | A text placed right before another clip does not shorten or cover that clip; a replaced text leaves only the new one | not run |
| D36 | Captions as texts: every line at its time, none missing | not run |
| D37 | A title with one word in another colour: the right word, in the right colour, also in Arabic | **failed** in 26.5.1 (2026-12-14): the word stayed the colour of the rest |
| D38 | *Highlighted word* and *Filling line* captions: the right word at the right time, the line does not jump or blink between words | not run; expected to fail, because it relies on D37 |

On 2026-12-14 a person tried the text build in Premiere and reported "it works", without saying which of D31 to D36 they went through. They stay "not run" until each has a result.

## Known limits, by design

- The CEP panel gives each change its own ordinary undo steps. With *Full control of Premiere* off it cannot add or remove effects or transitions, and cuts or moves to another track only clips without effects, keyframes or transitions of their own (D125, D128, D133).

- No colour settings can be changed yet: the range of Premiere's colour values is unknown until B4 is read on a real effect.
- The UXP panel has no audio effects, audio transitions, clip speed, caption tracks or playback: its interface does not offer them.
- Above 400 clips, effects are read only for selected clips.
- A cut is two undo steps, not one.
- Going back to a checkpoint opens a copy; it does not rewrite the sequence you were in.

## Recording results

Write the result in the table (passed / failed / different, with what happened), the Premiere version, and the date. Copy the panel's **Details** log and `%LOCALAPPDATA%\VibeEditor\logs` for anything that failed. A screenshot per failed row is enough.
