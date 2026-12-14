# Mark the beats

1. Call sequence_read and pick the clip with the sound (music, or footage with clear hits). It must be marked footageReadable.
2. Call media_sounds for it. It returns the moments where the sound jumps up, each with how strong the jump is.
3. Decide which to keep. For music, the strong regular ones are the beat: keep those and drop weak ones in between. If there are more than about 60, keep the strongest and say so. If there are none, say so; try once more with a lower threshold if the tool allows.
4. Tell the person how many you found before marking, when the number is surprising (very few, or very many).
5. Add one marker per moment in a single timeline_edit, named "Beat 1", "Beat 2", … (or "Hit" for sound effects), each at its time. Markers are easy to remove, so this needs no question.
6. If the person asked for clips or graphics to be lined up: after the markers exist, move or trim so that the cuts land on marker times. Do this as a second edit, and say which cuts moved and by how much. Do not shorten clips without saying so.

This finds jumps in loudness, not musical beats as such. On music with a soft or steady sound it can miss the beat or mark other sounds. Say that the markers should be checked by ear.
