# YouTube chapters

1. Call sequence_read. The video is the whole sequence, from 0 to its end. If it is not finished, say the times will be wrong once it is cut further, and ask whether to go on.
2. Read what is said with media_transcribe on the clips that carry the voice. For a video without speech use media_overview and look for changes of place or activity.
3. Find where the subject really changes. Aim for one chapter every two to five minutes, fewer for a short video. Do not cut at regular intervals.
4. Titles: two to six words in the language of the video, saying what happens there. No numbering, no bait, nothing that is not in the video.
5. Call chapters_plan. YouTube needs at least three chapters, the first at 0:00, each at least 10 seconds long. If the tool refuses, change the list. If the video is too short for three honest chapters, say so instead of inventing some.
6. Give the person the text exactly as returned, in a code block. Add the markers only if they asked for them.

Chapter times are rounded down to whole seconds. They fit only when the sequence is exported from its start.
