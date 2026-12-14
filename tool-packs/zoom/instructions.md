# Zooms and fades

motion_plan works out the keyframes for one clip and one preset, and gives back a preparedEdit to apply with timeline_edit { title, prepared }.

For several clips or several presets: call motion_plan for each first, then apply them all in ONE timeline_edit with prepared as a list of the ids. Applying one changes the timeline, which makes the others out of date.

Presets:
- punch-in: zooms in quickly at each moment in atSeconds, holds, and eases back. amountPercent (default 15) is how much bigger; seconds (default 1.2) is how long it stays zoomed. Good on the punchline, the reveal, the important word.
- slow-zoom: a steady push-in over the whole clip. amountPercent default 8.
- pop: the clip grows from nothing to full size in a third of a second. For pictures, logos and graphics, not for footage.
- fade-in, fade-out, fade-in-out: opacity over `seconds` (default 0.5).

Choosing the moments for punch-ins, when the person did not give them:
- If they said "on the important words" or similar and speech tools are available, transcribe the clip and choose the moments where a key word starts. Choose few: one every 8 to 15 seconds at most.
- If they said "on the loud moments", use media_sounds.
- Otherwise ask which moments, or propose three and wait.
State the moments you chose in your reply.

Rules:
- One preset per clip per call. Size presets (punch-in, slow-zoom, pop) replace any size animation the clip had; fades replace any opacity animation. The answer warns when that happens; pass the warning on.
- Zooming in enlarges the picture, so its edges are cropped and it gets softer. Above about 25% it shows.
- You cannot see the result. Say what was set, not how it looks.
- For anything the presets do not cover, use effect.setKeyframes yourself.
