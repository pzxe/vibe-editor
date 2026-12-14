<p align="center"><img src="../../assets/brand/banner.png" alt="Vibe coding? Nahhhh. Vibe editing." width="100%"></p>

<h1 align="center">Vibe Editor</h1>

<p align="center"><b>Vibe coding? Nahhhh. Vibe editing.</b><br><b>Een gratis, open-source AI-assistent in Adobe Premiere Pro.</b><br>Schrijf in de chat wat je wilt en het bewerkt je tijdlijn. Titels, ondertitels en beweging blijven tekst en keyframes van Premiere zelf, dus je kunt ze daarna met de hand veranderen.</p>

<p align="center"><a href="https://github.com/pzxe/vibe-editor/releases"><b>Downloaden voor Windows</b></a> · Versie 0.3.0 · Gratis · Apache-2.0</p>

[English](../../README.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [فارسی](README.fa.md) · [Français](README.fr.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Nederlands](README.nl.md) · [Polski](README.pl.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [ไทย](README.th.md) · [Türkçe](README.tr.md) · [اردو](README.ur.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-Hans.md) · [繁體中文](README.zh-Hant.md)

![Vibe Editor](../../assets/demo/edit.gif)

> **Vroege versie. Lees dit eerst.** In Premiere Pro 26.5.1 werkten knippen, beweging, overvloeiers, tekst, beelden, muziek en exporteren. Veel van de rest is alleen getest op een nagebootste Premiere. Werk met een kopie van je project en [laat ons weten](https://github.com/pzxe/vibe-editor/issues) wat er misgaat. De opnamen op deze pagina zijn in Premiere gemaakt met een ontwikkelversie waarin Claude via Claude Code antwoordt. In de download gebruikt de chat je eigen API-sleutel.

## Waarom Vibe Editor

Stiltes wegknippen, spraak omzetten in ondertitels en geluid opschonen wordt vaak als maandabonnement verkocht. Hier is het gratis.

- **Gratis.** Geen abonnement, geen proefperiode, geen watermerk, geen account bij ons.
- **Aan te passen.** Titels en ondertitels zijn Premiere-tekst, beweging bestaat uit gewone keyframes. Klik iets aan en bewerk het.
- **Op je computer.** Spraakherkenning, pauzes knippen, geluid opschonen en graphics draaien op je eigen computer.
- **Ongedaan maken.** Elke wijziging slaat een herstelpunt op. Eén druk maakt het hele werk ongedaan.
- **22 talen.** Ook talen die van rechts naar links worden geschreven.
- **Open.** Alle code staat hier. Iedereen kan hem lezen, controleren en verbeteren.

## Wat het kan

| Hulpmiddel | Wat het doet |
|---|---|
| Chat | "Knip de eerste tien seconden weg", "zoom langzaam in op deze clip", "verplaats dit naar het tweede spoor" |
| Tekst en titels | Echte Premiere-tekst met lettertype, kleur, plaats en beweging |
| Pauzes eruit knippen | Vindt de stille pauzes, knipt ze eruit en sluit de gaten |
| Ondertitels uit spraak | Jij kiest wie er luistert en hoe de ondertitels eruitzien. Ze gelden voor de geselecteerde clip of de hele tijdlijn |
| Ondertitelbestanden | Slaat SRT-bestanden op, klaar voor YouTube |
| Geluid opschonen | Minder achtergrondgeluid en een gelijkmatig volume. Het origineel blijft bewaard, uitgeschakeld |
| Zooms en fades | Punch-in-zooms, langzame zooms, fades |
| De beats markeren | Zet een marker op elke beat of plotseling geluid |
| Alledaagse bewerkingen | Knippen bij de afspeelkop, verwijderen, uit- en inschakelen, markers, sporen, de sequentie kopiëren, ongedaan maken |
| Geanimeerde graphics | Titels, onderschriften, tellers, neonborden, 3D-vormen en meer, met een transparante achtergrond |
| Effecten en overgangen | Voegt ze toe, past hun instellingen aan, animeert ze |
| YouTube-hoofdstukken | Leest wat er gezegd wordt en schrijft de hoofdstuklijst |
| Hoogtepunten | Vindt de beste momenten van een lange opname |
| Afbeeldingen, geluiden, video | Zoekt bestanden met een open licentie en vertelt je welke bronvermeldingen je verschuldigd bent |
| Bestanden | Maakt en leest Word, Excel, PDF, ZIP, afbeeldingen, video en geluid |
| Project | Mappen, sequenties, imports, ondertitelsporen, exporteren |
| Plug-ins | 55 gratis plug-ins en pakketten van andere makers, te installeren uit een lijst in het paneel |

## Zo ziet het eruit

[![Voyager](../../assets/demo/documentary.gif)](https://pzxe.github.io/vibe-editor/)

Deze korte film is vanuit de chat gemaakt: script, beelden, muziek, titels en overgangen, en daarna een paar korte berichten met correcties. Klik op de afbeelding voor de video met geluid. [Bronnen](../../assets/demo/CREDITS.md)

![Chat, Plugins, Instellingen, Over, Claude](../../assets/demo/tour.gif)

| Chat | Plugins |
|---|---|
| ![Chat](../../assets/screenshots/chat.png) | ![Plugins](../../assets/screenshots/plugins.png) |

| Instellingen | Over |
|---|---|
| ![Instellingen](../../assets/screenshots/settings.png) | ![Over](../../assets/screenshots/about.png) |

## Installeren

Je hebt Windows 10 of 11 (64-bits) nodig, Premiere Pro 26.3 of nieuwer, en Chrome of Edge voor ondertitels en graphics.

1. Open de [Releases-pagina](https://github.com/pzxe/vibe-editor/releases) en download het bestand dat eindigt op `setup.exe`.
2. Open het. Als Windows een waarschuwing toont, klik dan op **Meer informatie** en daarna op **Toch uitvoeren**. Het installatieprogramma is nog niet ondertekend, omdat een ondertekeningscertificaat geld kost.
3. Laat het Premiere-paneel aangevinkt staan en rond de installatie af.
4. Start Premiere, open een kopie van je project en kies **Window > Extensions > Vibe Editor**.
5. Voor ondertitels: open **Instellingen** in het paneel en download de spraakherkenning één keer (591 MB). Er is ook een trager en nauwkeuriger model (3,1 GB).

Om het te verwijderen gebruik je Windows-instellingen > Apps.

## Claude koppelen

Je vraagt alles in de chat, en de chat heeft een van deze twee nodig:

- **Je eigen Anthropic API-sleutel.** Druk bovenin het paneel op de Claude-knop en plak de sleutel. Anthropic brengt je in rekening wat je gebruikt. De sleutel wordt versleuteld op je computer opgeslagen.
- **Je eigen Claude Code.** Vink in het installatieprogramma het vakje voor Claude Code aan. Vraag Claude Code daarna je tijdlijn te bewerken terwijl Premiere en het Vibe Editor-paneel openstaan.

Met Claude gaan je berichten en de afbeeldingen, tekst en tijdlijngegevens die het nodig heeft naar Anthropic.

## Wat het nog niet kan

- Het draait alleen op Windows, en alleen met Premiere Pro.
- Het meeste is nog niet getest in een echte Premiere.
- Het kan de eigen transcriptie van Premiere niet starten. Je transcribeert in Premiere, slaat het SRT-bestand op en voegt het toe.
- Ondertitels die elk woord volgen gebruiken één tekstclip per woord, dus een lange video krijgt heel veel clips.
- Eén woord in een andere kleur binnen een tekst is in Premiere nog niet te zien.
- Het verwijdert niet uit zichzelf stopwoorden zoals "eh".
- Geen bewegende maskers, kleurenwielen of geneste sequenties.
- Claude ziet stilstaande beelden uit je video en een afbeelding van het geluid. Het kijkt of luistert niet.
- Sommige acties gebruiken een onderdeel van Premiere dat Adobe niet documenteert, dus een Premiere-update kan ze kapotmaken. Je kunt dit uitschakelen in Instellingen.
- De vertalingen zijn gemaakt door AI en nog niet gecontroleerd door moedertaalsprekers.

## Plug-ins van andere makers

De pagina Plug-ins verwijst naar het werk van deze mensen. Dank aan:

[@fayewave](https://github.com/fayewave) · [@eusouored](https://github.com/eusouored) · [@kimichenn](https://github.com/kimichenn) · [@wabimochi](https://github.com/wabimochi) · [@Kuredew](https://github.com/Kuredew) · [@tmoroney](https://github.com/tmoroney) · [@SysAdminDoc](https://github.com/SysAdminDoc) · [@Bulka0a](https://github.com/Bulka0a) · [@theakilvijay](https://github.com/theakilvijay) · [@hughminhphan](https://github.com/hughminhphan) · [@gyroflow](https://github.com/gyroflow) · [@ntsc-rs](https://github.com/ntsc-rs) · [@lukaszomasta](https://github.com/lukaszomasta) · [@Kemerd](https://github.com/Kemerd) · [@werman](https://github.com/werman) · [@lucianodato](https://github.com/lucianodato) · [@ZL-Audio](https://github.com/ZL-Audio) · [@michaelwillis](https://github.com/michaelwillis) · [@surge-synthesizer](https://github.com/surge-synthesizer) · [@jerryuhoo](https://github.com/jerryuhoo) · [@mzuther](https://github.com/mzuther) · [@igorski](https://github.com/igorski) · [@Alex25820](https://github.com/Alex25820) · [@luciansofronie](https://github.com/luciansofronie) · [@eryukselaskar](https://github.com/eryukselaskar)

[De volledige lijst, met licenties](../PLUGIN_CREDITS.md)

## Bouw met ons mee

Vibe Editor is gratis, de code is open en er valt nog veel te verbeteren. Iedereen is welkom, of je nu programmeert of alleen monteert. Probeer het en [vertel ons wat er misging](https://github.com/pzxe/vibe-editor/issues), schrijf een idee op, verbeter een vertaling of pas de code aan. Je mag het project ook kopiëren en er iets van jezelf van maken. [Zo doe je mee](../../CONTRIBUTING.md)

## Hulp en ideeën

Open **Over** in het paneel om een probleem te melden of een idee te sturen, of schrijf op de [Issues-pagina](https://github.com/pzxe/vibe-editor/issues). Als Vibe Editor je helpt, helpt een ster anderen om het te vinden.

[Gebruikershandleiding](../USER_GUIDE.md) · [Problemen en antwoorden](../TROUBLESHOOTING.md) · [Wat er veranderd is](../../CHANGELOG.md) · [Voor ontwikkelaars](../DEVELOPMENT.md) · [Beveiliging](../../SECURITY.md) · [Bijdragen](../../CONTRIBUTING.md)

## Licentie

[Apache License 2.0](../../LICENSE). Vibe Editor is een onafhankelijk project. Het is niet gemaakt, goedgekeurd of ondersteund door Adobe of Anthropic. Premiere Pro is een handelsmerk van Adobe en Claude is een handelsmerk van Anthropic. Je hebt je eigen gelicentieerde Premiere Pro nodig.
