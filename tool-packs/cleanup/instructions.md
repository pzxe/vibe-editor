# Cut out pauses

This takes two edits, because a clip has to be cut into pieces before the silent pieces can be removed.

1. Call sequence_read. Pick the clip: the one the person named or selected, or the main talking clip. It must be marked footageReadable. If several recordings need tightening, do them one at a time.
2. Call cleanup_plan with that clipId. Defaults suit ordinary speech. Change them only for a reason:
   - quieterThanDb: -35 by default. Use -30 if there is background noise and nothing was found; -40 if quiet speech is being cut.
   - minPauseSeconds: 0.6 by default. Lower (0.4) for a fast, punchy cut; higher (1.0) to remove only long dead air.
   - detect: "quiet" by default. Use "speech" when there is music, wind, a game or other sound behind the voice, so that a pause is never quiet. It takes longer and needs speech recognition. Everything where nobody speaks is cut, including laughter and sounds that may matter, so say so.
   - cut: stretches of speech to take out as well, such as filler words ("um", "يعني"), a sentence said twice, or a part the person does not want. Read them with media_transcribe and wordTimes first, and use those times. Cut only what the person asked for. A word in the middle of fluent speech is hard to cut cleanly: leave those and say so. With pauses false only these stretches are cut.
   - keepSeconds: 0.15 of quiet is left on each side of a pause so words are not clipped.
3. It answers with a stage and a preparedEdit id.
   - stage "cut": apply it with timeline_edit { title, prepared }. It runs at once. Then call cleanup_plan again with the same clipId and the same settings. If the answer gave a cutsId, give that in place of cut, because the times on the timeline change. Keep using it until the answer is "nothing".
   - stage "remove": apply it with timeline_edit { title, prepared }. This one WAITS for the person, because it removes pieces. Tell them how many pauses and how many seconds would go, mention any warnings, and stop.
   - stage "nothing": tell them no pauses of that length were found, and offer a lower minPauseSeconds or a different loudness.
4. If the answer says more pauses remain, tell the person that the first batch is done and offer to continue. To continue, call sequence_read (the clip ids changed) and start again from step 2 with any piece of the same recording.

What to tell the person: pauses are cut by loudness or by whether somebody speaks, not by meaning. A pause for effect is cut like any other. Every clip made from the same recording (its picture and its sound) is cut together. Clips on other tracks are not moved, so titles, graphics and music placed later may no longer line up; the warnings say which. Restore on the change puts everything back.

Never remove pauses by hand with clip.split and clip.remove when cleanup_plan is available: the arithmetic is easy to get wrong.
