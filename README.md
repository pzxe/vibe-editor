<p align="center"><img src="assets/brand/logo-512.png" alt="Vibe Editor" width="150"></p>

<h1 align="center">Vibe Editor</h1>

<p align="center"><b>A free, open-source AI assistant inside Adobe Premiere Pro.</b><br>Say what you want in the chat and it edits your timeline. Titles, captions and movement stay Premiere's own text and keyframes, so you can change them by hand afterwards.</p>

<p align="center"><a href="https://github.com/pzxe/vibe-editor/releases"><b>Download for Windows</b></a> · Version 0.3.0 · Free · Apache-2.0</p>

[English](README.md) · [العربية](docs/readme/README.ar.md) · [বাংলা](docs/readme/README.bn.md) · [Deutsch](docs/readme/README.de.md) · [Español](docs/readme/README.es.md) · [فارسی](docs/readme/README.fa.md) · [Français](docs/readme/README.fr.md) · [हिन्दी](docs/readme/README.hi.md) · [Bahasa Indonesia](docs/readme/README.id.md) · [Italiano](docs/readme/README.it.md) · [日本語](docs/readme/README.ja.md) · [한국어](docs/readme/README.ko.md) · [Nederlands](docs/readme/README.nl.md) · [Polski](docs/readme/README.pl.md) · [Português](docs/readme/README.pt.md) · [Русский](docs/readme/README.ru.md) · [ไทย](docs/readme/README.th.md) · [Türkçe](docs/readme/README.tr.md) · [اردو](docs/readme/README.ur.md) · [Tiếng Việt](docs/readme/README.vi.md) · [简体中文](docs/readme/README.zh-Hans.md) · [繁體中文](docs/readme/README.zh-Hant.md)

![One message in the chat cuts three clips, adds movement, dissolves and titles, and the result plays in Premiere Pro](assets/demo/edit.gif)

> **Early version. Please read this first.** Cutting, movement, cross dissolves, text, picture and music search and export have worked in Premiere Pro 26.5.1. Much of the rest has been tested only on a simulated Premiere. Work on a copy of your project, and [tell us](https://github.com/pzxe/vibe-editor/issues) what goes wrong.

## Why Vibe Editor

Cutting out silence, turning speech into captions and cleaning up sound are often sold as monthly subscriptions. Here they are free.

- **Free.** You pay us nothing and make no account with us. If you use an Anthropic API key, Anthropic bills you for it.
- **Yours to change.** Titles and captions are Premiere text. Movement is ordinary keyframes. Click anything and edit it.
- **On your computer.** Speech recognition, pause cutting, sound cleaning and graphics run on your own computer.
- **Undo.** Every change saves a restore point. One press takes the whole job back.
- **22 languages.** Right-to-left languages included.
- **Open.** All the code is here. Anyone can read it, check it and improve it.

## What it can do

| Tool | What it does |
|---|---|
| Chat | "Cut the first ten seconds", "zoom in slowly on this clip", "move this to the second track" |
| Text and titles | Real Premiere text with font, color, place and movement |
| Cut out pauses | Finds the silent pauses, cuts them out and closes the gaps |
| Captions from speech | A caption track or styled text. They cover the selected clip or the whole timeline |
| Subtitle files | Saves SRT files, ready for YouTube |
| Clean up sound | Less background noise and an even volume. The original is kept, switched off |
| Zooms and fades | Punch-in zooms, slow zooms, fades |
| Mark the beats | Puts a marker on each beat or sudden sound |
| Everyday edits | Cut at the playhead, remove, turn off and on, markers, tracks, copy the sequence, undo |
| Animated graphics | When you agree to a finished clip: titles, lower thirds, counters, neon signs, 3D shapes and more, with a transparent background |
| Effects and transitions | Adds them, changes their settings, animates them |
| YouTube chapters | Reads what is said and writes the chapter list |
| Highlights | Finds the best moments of a long recording |
| Pictures, sounds, video | Searches openly licensed files and tells you which credits you owe |
| Files | Makes and reads Word, Excel, PDF, ZIP, pictures, video and sound |
| Project | Bins, sequences, imports, caption tracks, export |
| Plugins | 55 free plugins and packs by other makers, installed from a list inside the panel |

## What it looks like

### A 45-second documentary, made from the chat

[![The Voyager film being built in Premiere Pro, then the finished film](assets/demo/documentary.gif)](https://pzxe.github.io/vibe-editor/)

**[Watch the film with sound](https://pzxe.github.io/vibe-editor/)**

The request was one message. Claude wrote the script, found the pictures and the music in openly licensed libraries, and built the sequence with zooms, dissolves, titles and a music fade. Two more messages fixed pictures that did not fill the frame. The text, clips and keyframes are all still editable in Premiere.

Pictures by NASA, Kevin M. Gill, Justin Cowart and others, some under CC BY 2.0. Music by bainmack. [Every source and license](assets/demo/CREDITS.md).

### The panel

![Chat, Plugins, Settings, About and the Claude model menu](assets/demo/tour.gif)

| Chat | Plugins |
|---|---|
| ![Asking Claude about the timeline](assets/screenshots/chat.png) | ![The list of plugins](assets/screenshots/plugins.png) |

| Settings | About |
|---|---|
| ![The Settings page](assets/screenshots/settings.png) | ![The About page](assets/screenshots/about.png) |

| Choose the Claude model | The result of one request |
|---|---|
| ![The Claude menu with its list of models](assets/screenshots/claude.png) | ![Titles on the timeline](assets/screenshots/edit.png) |

Everything here was recorded inside Premiere Pro 26.5.1. Waiting time was cut or sped up. The recordings use a development build in which Claude answers through Claude Code. In the download, the same menu uses your own Anthropic API key.

## Install

You need Windows 10 or 11 (64-bit), Premiere Pro 26.3 or newer, and Chrome or Edge for captions and graphics.

1. Open the [Releases page](https://github.com/pzxe/vibe-editor/releases) and download the file that ends in `setup.exe`.
2. Open it. If Windows shows a warning, press **More info**, then **Run anyway**. The installer is not signed yet, because a signing certificate costs money.
3. Leave the Premiere panel ticked and finish.
4. Start Premiere, open a copy of your project and choose **Window > Extensions > Vibe Editor**.
5. For captions: open **Settings** in the panel and download speech recognition once (591 MB). A slower and more accurate model is there too (3.1 GB).

To remove it, use Windows Settings > Apps.

## Connect Claude

You ask for everything in the chat, and the chat needs one of these two:

- **Your own Anthropic API key.** Press the Claude button at the top of the panel and paste the key. Anthropic bills you for what you use. The key is stored encrypted on your computer.
- **Your own Claude Code.** Tick the box for Claude Code in the installer. Then ask Claude Code to edit your timeline while Premiere and the Vibe Editor panel are open.

With Claude, your messages and the pictures, text and timeline details it needs go to Anthropic.

## What it cannot do yet

- It runs only on Windows, and only with Premiere Pro.
- Most of it has not been tested in a real Premiere yet.
- It cannot start Premiere's own transcription. You transcribe in Premiere, save the SRT file and attach it.
- Captions that follow each word use one text clip for every word, so a long video gets a lot of clips.
- Giving one word its own color inside a text does not show in Premiere yet. The *Highlighted word* and *Filling line* captions rely on it, so their words may all look the same.
- It does not remove filler words such as "um" by itself.
- No moving masks, color wheels or nested sequences.
- Claude sees still pictures from your video and a picture of the sound. It does not watch or hear.
- Some actions use a part of Premiere that Adobe does not document, so a Premiere update can break them. You can switch this off in Settings.
- The translations were made by AI and have not been checked by native speakers.

## Plugins by other makers

The Plugins page points to the work of these people. Thank you:

[@fayewave](https://github.com/fayewave) · [@eusouored](https://github.com/eusouored) · [@kimichenn](https://github.com/kimichenn) · [@wabimochi](https://github.com/wabimochi) · [@Kuredew](https://github.com/Kuredew) · [@tmoroney](https://github.com/tmoroney) · [@SysAdminDoc](https://github.com/SysAdminDoc) · [@Bulka0a](https://github.com/Bulka0a) · [@theakilvijay](https://github.com/theakilvijay) · [@hughminhphan](https://github.com/hughminhphan) · [@gyroflow](https://github.com/gyroflow) · [@ntsc-rs](https://github.com/ntsc-rs) · [@lukaszomasta](https://github.com/lukaszomasta) · [@Kemerd](https://github.com/Kemerd) · [@werman](https://github.com/werman) · [@lucianodato](https://github.com/lucianodato) · [@ZL-Audio](https://github.com/ZL-Audio) · [@michaelwillis](https://github.com/michaelwillis) · [@surge-synthesizer](https://github.com/surge-synthesizer) · [@jerryuhoo](https://github.com/jerryuhoo) · [@mzuther](https://github.com/mzuther) · [@igorski](https://github.com/igorski) · [@Alex25820](https://github.com/Alex25820) · [@luciansofronie](https://github.com/luciansofronie) · [@eryukselaskar](https://github.com/eryukselaskar)

[The full list, with licenses](docs/PLUGIN_CREDITS.md)

## Help and ideas

Open **About** in the panel to report a problem or send an idea, or write on the [Issues page](https://github.com/pzxe/vibe-editor/issues). If Vibe Editor helps you, a star helps others find it.

[User guide](docs/USER_GUIDE.md) · [Problems and answers](docs/TROUBLESHOOTING.md) · [What changed](CHANGELOG.md) · [For developers](docs/DEVELOPMENT.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## License

[Apache License 2.0](LICENSE). Vibe Editor is an independent project. It is not made, endorsed or supported by Adobe or Anthropic. Premiere Pro is a trademark of Adobe, and Claude is a trademark of Anthropic. You need your own licensed Premiere Pro.
