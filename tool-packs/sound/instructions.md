# Clean up sound

1. Call sequence_read and find the clip the person means. If several could be meant, ask.
2. Say what this can do: it turns down steady noise (a fan, hiss, hum, rumble) and sets the whole to a normal speaking level. It does not even out a loud and a quiet speaker, and it does not remove single noises, echo, or music under a voice.
3. Call audio_clean with strength medium. Use light when the noise is faint, strong only when the person asks for more: it can make a voice sound hollow.
4. If it says there is no free audio track, add one with track.add when operationsAvailableNow has it, otherwise ask the person to add a track.
5. The person can play the cleaned sound in the chat. If they asked for the sound to be fixed, apply the preparedEdit; if they wanted to hear it first, wait.
6. Report what you did: the new sound is on its own track, the original is turned off and still there. To go back, they press Undo or Restore. Ask them to listen, because you cannot hear it.

For another strength, first take back the edit with timeline_undo or Restore, so that two copies do not play together.
If the recording is also to be tightened, clean it first, then use the cleanup workflow: the cleaned copy is cut together with the original.
