VIBE EDITOR (pre-release)
An AI editing assistant for Adobe Premiere Pro. Open source, Apache License 2.0.

READ THIS FIRST
  This version has never been run inside Premiere Pro. It was built and tested against a
  simulated Premiere only, and it does not install a panel into Premiere. What you can do
  with it today is run the assistant and try it on a simulated timeline.

YOU NEED
  Windows 10 or 11 (64-bit), and Chrome or Edge to draw graphics.
  To talk to Claude: your own Anthropic API key, or your own Claude Code connected to Vibe
  Editor.
  Node.js and FFmpeg are included.

TWO WAYS TO GET IT
  VibeEditor-<version>-setup.exe      installs it, with Start menu entries and an uninstaller
  VibeEditor-<version>-portable.zip   unzip anywhere and double-click "Start Vibe Editor.cmd"

USE
  Start menu > Vibe Editor. A window opens and stays open; your browser shows the chat.
  It connects by itself. There is no code to type.
  To try it on a made-up timeline: "Vibe Editor (try without Premiere)".
  Settings > This computer shows what was found, how far Premiere is from being
  ready and why, and offers one extra download: speech recognition.

REMOVE
  Windows Settings > Apps > Installed apps > Vibe Editor > Uninstall.
  It asks whether to also delete your chats and settings (%LOCALAPPDATA%\VibeEditor).
  Portable: delete the folder.

Licences of the open-source code inside: THIRD-PARTY-NOTICES.txt, node\LICENSE, ffmpeg\LICENSE.txt
