VIBE EDITOR (pre-release, with the Premiere panel)
An AI editing assistant for Adobe Premiere Pro. Open source, Apache License 2.0.

READ THIS FIRST
  This is an early version. Cutting, movement, dissolves, text, media search and export have
  worked in Premiere Pro 26.5.1. Much of the rest has been tested only on a simulated
  Premiere. Work on a copy of your project.

YOU NEED
  Windows 10 or 11 (64-bit), Premiere Pro 26.3 or later, and Chrome or Edge to draw graphics.
  You ask for everything in the chat, and the chat needs your own Anthropic API key. Or
  connect your own Claude Code to Vibe Editor and ask there. Node.js and FFmpeg are included.

USE
  Open Premiere, then Window > Extensions > Vibe Editor. The panel starts Vibe Editor by
  itself. There is no window to keep open and no code to type. It stops when Premiere closes.
  "Vibe Editor" in the Start menu or on the desktop is the help window: what is ready, how to
  start, and how to connect Claude.

NOT INSTALLED, ONLY UNZIPPED?
  Double-click "Add panel to Premiere.cmd" once, and again if you move the folder.

REMOVE
  Windows Settings > Apps > Installed apps > Vibe Editor > Uninstall.
  It asks whether to also delete your chats and settings (%LOCALAPPDATA%\VibeEditor).

Licences of the open-source code inside: THIRD-PARTY-NOTICES.txt, node\LICENSE, ffmpeg\LICENSE.txt
