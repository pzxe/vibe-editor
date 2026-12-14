<p align="center"><img src="../../assets/brand/banner.png" alt="Vibe coding? Nahhhh. Vibe editing." width="100%"></p>

<h1 align="center">Vibe Editor</h1>

<p align="center"><b>Vibe coding? Nahhhh. Vibe editing.</b><br><b>Ein kostenloser, quelloffener KI-Assistent direkt in Adobe Premiere Pro.</b><br>Schreib im Chat, was du möchtest, und es bearbeitet deine Timeline. Titel, Untertitel und Bewegung bleiben Text und Keyframes von Premiere, du kannst sie also danach von Hand ändern.</p>

<p align="center"><a href="https://github.com/pzxe/vibe-editor/releases"><b>Für Windows herunterladen</b></a> · Version 0.3.0 · Kostenlos · Apache-2.0</p>

[English](../../README.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [فارسی](README.fa.md) · [Français](README.fr.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Nederlands](README.nl.md) · [Polski](README.pl.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [ไทย](README.th.md) · [Türkçe](README.tr.md) · [اردو](README.ur.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-Hans.md) · [繁體中文](README.zh-Hant.md)

![Vibe Editor](../../assets/demo/edit.gif)

> **Frühe Version. Bitte zuerst lesen.** In Premiere Pro 26.5.1 haben Schnitt, Bewegung, Überblendungen, Text, Bilder, Musik und Export funktioniert. Vieles andere wurde nur an einem simulierten Premiere getestet. Arbeite mit einer Kopie deines Projekts und [sag uns](https://github.com/pzxe/vibe-editor/issues), was schiefgeht. Die Aufnahmen auf dieser Seite entstanden in Premiere mit einer Entwicklungsversion, in der Claude über Claude Code antwortet. Im Download nutzt der Chat deinen eigenen API-Schlüssel.

## Warum Vibe Editor

Stille herausschneiden, Sprache in Untertitel verwandeln und Ton säubern wird oft als Monatsabo verkauft. Hier ist es kostenlos.

- **Kostenlos.** Kein Abo, keine Testphase, kein Wasserzeichen, kein Konto bei uns.
- **Änderbar.** Titel und Untertitel sind Premiere-Text, Bewegung besteht aus normalen Keyframes. Klicke etwas an und bearbeite es.
- **Auf deinem Computer.** Spracherkennung, Pausenschnitt, Tonbereinigung und Grafiken laufen auf deinem eigenen Rechner.
- **Rückgängig.** Jede Änderung speichert einen Wiederherstellungspunkt. Ein Klick macht die ganze Arbeit rückgängig.
- **22 Sprachen.** Auch Sprachen, die von rechts nach links geschrieben werden.
- **Offen.** Der gesamte Code ist hier. Jeder kann ihn lesen, prüfen und verbessern.

## Was es kann

| Werkzeug | Was es tut |
|---|---|
| Chat | „Schneide die ersten zehn Sekunden weg“, „zoome langsam in diesen Clip“, „verschiebe das auf die zweite Spur“ |
| Text und Titel | Echter Premiere-Text mit Schrift, Farbe, Position und Bewegung |
| Pausen herausschneiden | Findet die stillen Pausen, schneidet sie heraus und schließt die Lücken |
| Untertitel aus Sprache | Du wählst, wer zuhört und wie die Untertitel aussehen. Sie gelten für den ausgewählten Clip oder die ganze Timeline |
| Untertiteldateien | Speichert SRT-Dateien, fertig für YouTube |
| Ton bereinigen | Weniger Hintergrundgeräusche und eine gleichmäßige Lautstärke. Das Original bleibt erhalten, ausgeschaltet |
| Zooms und Überblendungen | Punch-in-Zooms, langsame Zooms, Überblendungen |
| Beats markieren | Setzt einen Marker auf jeden Beat oder plötzlichen Klang |
| Alltägliche Schnitte | Am Abspielkopf schneiden, entfernen, aus- und einschalten, Marker, Spuren, Sequenz kopieren, rückgängig machen |
| Animierte Grafiken | Titel, Bauchbinden, Zähler, Neonschilder, 3D-Formen und mehr, mit transparentem Hintergrund |
| Effekte und Übergänge | Fügt sie hinzu, ändert ihre Einstellungen, animiert sie |
| YouTube-Kapitel | Liest, was gesagt wird, und schreibt die Kapitelliste |
| Highlights | Findet die besten Momente einer langen Aufnahme |
| Bilder, Sounds, Videos | Sucht frei lizenzierte Dateien und sagt dir, welche Quellenangaben du schuldest |
| Dateien | Erstellt und liest Word, Excel, PDF, ZIP, Bilder, Videos und Sounds |
| Projekt | Ordner, Sequenzen, Importe, Untertitelspuren, Export |
| Plugins | 55 kostenlose Plugins und Pakete anderer Entwickler, installiert aus einer Liste im Panel |

## So sieht es aus

[![Voyager](../../assets/demo/documentary.gif)](https://pzxe.github.io/vibe-editor/)

Dieser Kurzfilm entstand im Chat: Skript, Bilder, Musik, Titel und Überblendungen, danach ein paar kurze Nachrichten mit Korrekturen. Klicke auf das Bild, um das Video mit Ton zu sehen. [Quellen](../../assets/demo/CREDITS.md)

![Chat, Plugins, Einstellungen, Info, Claude](../../assets/demo/tour.gif)

| Chat | Plugins |
|---|---|
| ![Chat](../../assets/screenshots/chat.png) | ![Plugins](../../assets/screenshots/plugins.png) |

| Einstellungen | Info |
|---|---|
| ![Einstellungen](../../assets/screenshots/settings.png) | ![Info](../../assets/screenshots/about.png) |

## Installation

Du brauchst Windows 10 oder 11 (64 Bit), Premiere Pro 26.3 oder neuer und Chrome oder Edge für Untertitel und Grafiken.

1. Öffne die [Releases-Seite](https://github.com/pzxe/vibe-editor/releases) und lade die Datei herunter, die auf `setup.exe` endet.
2. Öffne sie. Wenn Windows eine Warnung anzeigt, klicke auf **Weitere Informationen** und dann auf **Trotzdem ausführen**. Der Installer ist noch nicht signiert, weil ein Signaturzertifikat Geld kostet.
3. Lass das Premiere-Panel angehakt und schließe die Installation ab.
4. Starte Premiere, öffne eine Kopie deines Projekts und wähle **Window > Extensions > Vibe Editor**.
5. Für Untertitel: Öffne im Panel die **Einstellungen** und lade die Spracherkennung einmalig herunter (591 MB). Dort gibt es auch ein langsameres, genaueres Modell (3,1 GB).

Zum Entfernen verwende die Windows-Einstellungen > Apps.

## Claude verbinden

Alles wird im Chat angefragt, und der Chat braucht eine dieser beiden Möglichkeiten:

- **Dein eigener Anthropic-API-Schlüssel.** Klicke oben im Panel auf die Claude-Schaltfläche und füge den Schlüssel ein. Anthropic berechnet dir, was du nutzt. Der Schlüssel wird verschlüsselt auf deinem Computer gespeichert.
- **Dein eigenes Claude Code.** Hake im Installer das Kästchen für Claude Code an. Bitte dann Claude Code, deine Timeline zu bearbeiten, während Premiere und das Vibe-Editor-Panel geöffnet sind.

Bei der Nutzung von Claude gehen deine Nachrichten sowie die Bilder, Texte und Timeline-Details, die es braucht, an Anthropic.

## Was noch nicht geht

- Es läuft nur unter Windows und nur mit Premiere Pro.
- Das Meiste wurde noch nicht in einem echten Premiere getestet.
- Es kann die eigene Transkription von Premiere nicht starten. Du transkribierst in Premiere, speicherst die SRT-Datei und hängst sie an.
- Untertitel, die jedem Wort folgen, brauchen einen Textclip pro Wort. Ein langes Video bekommt so sehr viele Clips.
- Ein einzelnes Wort in anderer Farbe innerhalb eines Textes wird in Premiere noch nicht angezeigt.
- Füllwörter wie „äh“ entfernt es nicht von selbst.
- Keine bewegten Masken, keine Farbräder, keine verschachtelten Sequenzen.
- Claude sieht Standbilder aus deinem Video und ein Bild des Tons. Es schaut nicht zu und hört nicht zu.
- Manche Aktionen nutzen einen Teil von Premiere, den Adobe nicht dokumentiert, daher kann ein Premiere-Update sie kaputt machen. Du kannst das in den Einstellungen ausschalten.
- Die Übersetzungen wurden von einer KI erstellt und noch nicht von Muttersprachlern geprüft.

## Plugins anderer Entwickler

Die Plugin-Seite verweist auf die Arbeit dieser Leute. Danke:

[@fayewave](https://github.com/fayewave) · [@eusouored](https://github.com/eusouored) · [@kimichenn](https://github.com/kimichenn) · [@wabimochi](https://github.com/wabimochi) · [@Kuredew](https://github.com/Kuredew) · [@tmoroney](https://github.com/tmoroney) · [@SysAdminDoc](https://github.com/SysAdminDoc) · [@Bulka0a](https://github.com/Bulka0a) · [@theakilvijay](https://github.com/theakilvijay) · [@hughminhphan](https://github.com/hughminhphan) · [@gyroflow](https://github.com/gyroflow) · [@ntsc-rs](https://github.com/ntsc-rs) · [@lukaszomasta](https://github.com/lukaszomasta) · [@Kemerd](https://github.com/Kemerd) · [@werman](https://github.com/werman) · [@lucianodato](https://github.com/lucianodato) · [@ZL-Audio](https://github.com/ZL-Audio) · [@michaelwillis](https://github.com/michaelwillis) · [@surge-synthesizer](https://github.com/surge-synthesizer) · [@jerryuhoo](https://github.com/jerryuhoo) · [@mzuther](https://github.com/mzuther) · [@igorski](https://github.com/igorski) · [@Alex25820](https://github.com/Alex25820) · [@luciansofronie](https://github.com/luciansofronie) · [@eryukselaskar](https://github.com/eryukselaskar)

[Die ganze Liste mit Lizenzen](../PLUGIN_CREDITS.md)

## Bau mit uns daran

Vibe Editor ist kostenlos, der Code ist offen, und es gibt noch viel zu verbessern. Alle sind willkommen, ob du programmierst oder nur schneidest. Probier es aus und [sag uns, was nicht ging](https://github.com/pzxe/vibe-editor/issues), schreib eine Idee auf, verbessere eine Übersetzung oder den Code. Du darfst das Projekt auch kopieren und etwas Eigenes daraus machen. [So machst du mit](../../CONTRIBUTING.md)

## Hilfe und Ideen

Öffne **Info** im Panel, um ein Problem zu melden oder eine Idee zu schicken, oder schreibe auf der [Issues-Seite](https://github.com/pzxe/vibe-editor/issues). Wenn dir Vibe Editor hilft, hilft ein Stern anderen, es zu finden.

[Benutzerhandbuch](../USER_GUIDE.md) · [Probleme und Antworten](../TROUBLESHOOTING.md) · [Was sich geändert hat](../../CHANGELOG.md) · [Für Entwickler](../DEVELOPMENT.md) · [Sicherheit](../../SECURITY.md) · [Mitwirken](../../CONTRIBUTING.md)

## Lizenz

[Apache License 2.0](../../LICENSE). Vibe Editor ist ein unabhängiges Projekt. Es wird nicht von Adobe oder Anthropic entwickelt, empfohlen oder unterstützt. Premiere Pro ist eine Marke von Adobe, und Claude ist eine Marke von Anthropic. Du brauchst dein eigenes lizenziertes Premiere Pro.
