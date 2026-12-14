# UXP or CEP for the Premiere panel

Evaluated on 2026-12-12 against the operations Vibe Editor really uses. Sources: Adobe's type definitions for Premiere 26.5 (`@adobe/premierepro`), and Adobe's ExtendScript and CEP documentation. Nothing here was run in Premiere.

| What Vibe Editor needs | UXP, 26.5 | CEP with documented ExtendScript |
|---|---|---|
| Read sequence, tracks, clips, effects, keyframes, markers | Yes | Yes |
| Move, trim, remove, disable, rename a clip | Yes | Yes |
| Import a file and put it on a track | Yes | Yes |
| Add and remove a **video effect** | Yes | **No.** Only through QE, which is undocumented |
| Add and remove a **video transition** | Yes | **No.** Only through QE |
| Keyframes with easing | Yes | Yes |
| Several changes as one step, with a name in Edit › Undo | Yes (`executeTransaction`) | **No documented way** |
| Cut a clip | By copy and trim; native from 27.1 | No razor. By placing the rest of the file again, only for clips without effects or keyframes of their own (D128) |
| Create a caption track | No | Yes |
| Change clip speed | No | No |
| Show the chat page in the panel | Yes | Yes |
| Future | Where Adobe adds features | Interface frozen since 23.0. Adobe plans CEP off by default from December 2028 and gone at the end of 2029 |

> **Updated 2026-12-13 (D125–D128).** There are now two panels. The CEP one exists because a UXP panel can only be added with Creative Cloud Desktop, while a signed CEP panel is a folder. It did less, as the table shows; since D133 it uses QE for those rows, with a switch to turn that off. The evaluation below is why UXP stays the main one.

**Decision on 2026-12-12: UXP, one implementation.** Not because it is newer: three things Vibe Editor already does (effects, transitions, one named undo step) cannot be done from CEP without undocumented interfaces, which this project does not use. CEP's one advantage, caption tracks, does not outweigh that; captions are rendered as graphics. 
**What would reopen this:** the checklist in `REAL_PREMIERE_CHECKLIST.md` showing that the UXP interface fails at something essential that documented ExtendScript can do. `PremiereAdapter` is the only part that would need a second version.
