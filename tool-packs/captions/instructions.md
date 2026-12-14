# Captions from speech

1. Call sequence_read and pick the clip whose speech is to be captioned (it must be marked footageReadable). With no clip id, everything said on the timeline is captioned.
2. Decide how they should be, from what the person said. Both kinds are Premiere's own text and can be edited there:
   - as "track" (default): a Premiere caption track. For ordinary subtitles.
   - as "texts": every line is its own text clip with a style and a movement. For Reels, Shorts, TikTok, or when they ask for styled or animated captions. style "word" gives one big word at a time, "highlight" colours the word being said, "fill" colours the words as they are said (accent is that colour). These make one clip for every word, so on long videos prefer plain. Settings: font, size, color, accent, position, box, move. For vertical video maxCharsPerLine is about 20.
   - as "video" makes a finished clip that cannot be edited. Only when the person asked for that or agreed to it.
3. Call captions_make with the clipId and those settings. It may answer STILL LISTENING: call it again with exactly the same input. Tell the person it is working if this takes more than one extra call.
4. READY comes with the caption lines and a preparedEdit. Read the lines. Speech recognition gets names, numbers and unusual words wrong. If you know the right word from the conversation, correct it with transcript_fix and call captions_make again before placing. If you only suspect a mistake, ask. If the person wants to go through the text themselves, show it with transcript_open and wait.
5. Apply the preparedEdit with timeline_edit { title, prepared }. If the answer had notAllYet, go on with fromSeconds until every part is placed. If there is no free video track for texts, add one with track.add first.
6. Report: how many lines, where they are, that they can be edited in Premiere, and that the text came from speech recognition and should be read through once.

For YouTube's own captions, captions_export alone gives the SRT file.
