<p align="center"><img src="../../assets/brand/banner.png" alt="Vibe coding? Nahhhh. Vibe editing." width="100%"></p>

<h1 align="center">Vibe Editor</h1>

<p align="center"><b>Vibe coding? Nahhhh. Vibe editing.</b><br><b>Un assistente IA gratuito e open source dentro Adobe Premiere Pro.</b><br>Scrivi in chat quello che vuoi e modifica la tua timeline. Titoli, sottotitoli e movimento restano testo e fotogrammi chiave di Premiere, quindi dopo puoi cambiarli a mano.</p>

<p align="center"><a href="https://github.com/pzxe/vibe-editor/releases"><b>Scarica per Windows</b></a> · Versione 0.3.0 · Gratis · Apache-2.0</p>

[English](../../README.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [فارسی](README.fa.md) · [Français](README.fr.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Nederlands](README.nl.md) · [Polski](README.pl.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [ไทย](README.th.md) · [Türkçe](README.tr.md) · [اردو](README.ur.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-Hans.md) · [繁體中文](README.zh-Hant.md)

![Vibe Editor](../../assets/demo/edit.gif)

> **Versione iniziale. Leggi prima questo.** In Premiere Pro 26.5.1 hanno funzionato tagli, movimento, dissolvenze incrociate, testo, immagini, musica ed esportazione. Gran parte del resto è stata provata solo su un Premiere simulato. Lavora su una copia del progetto e [dicci](https://github.com/pzxe/vibe-editor/issues) che cosa non va. Le registrazioni di questa pagina sono state fatte dentro Premiere con una versione di sviluppo in cui Claude risponde tramite Claude Code. Nella versione da scaricare la chat usa la tua chiave API.

## Perché Vibe Editor

Tagliare i silenzi, trasformare il parlato in sottotitoli e pulire l'audio si vende spesso in abbonamento mensile. Qui è gratis.

- **Gratis.** Nessun abbonamento, nessuna prova, nessuna filigrana, nessun account con noi.
- **Modificabile.** Titoli e sottotitoli sono testo di Premiere, il movimento è fatto di normali fotogrammi chiave. Fai clic su un elemento e modificalo.
- **Sul tuo computer.** Riconoscimento vocale, taglio delle pause, pulizia dell'audio e grafiche girano sul tuo computer.
- **Annulla.** Ogni modifica salva un punto di ripristino. Un tocco annulla tutto il lavoro.
- **22 lingue.** Comprese quelle che si scrivono da destra a sinistra.
- **Aperto.** Tutto il codice è qui. Chiunque può leggerlo, controllarlo e migliorarlo.

## Cosa sa fare

| Strumento | Cosa fa |
|---|---|
| Chat | «Taglia i primi dieci secondi», «fai uno zoom lento su questa clip», «sposta questo sulla seconda traccia» |
| Testo e titoli | Vero testo di Premiere con carattere, colore, posizione e movimento |
| Taglia le pause | Trova le pause silenziose, le taglia e richiude gli spazi |
| Sottotitoli dal parlato | Scegli chi ascolta e che aspetto hanno i sottotitoli. Coprono la clip selezionata o l'intera timeline |
| File di sottotitoli | Salva file SRT, pronti per YouTube |
| Pulisci il suono | Meno rumore di fondo e un volume uniforme. L'originale viene conservato, disattivato |
| Zoom e dissolvenze | Zoom a scatto, zoom lenti, dissolvenze |
| Segna i beat | Mette un marcatore su ogni beat o suono improvviso |
| Modifiche di tutti i giorni | Taglia alla testina di riproduzione, rimuovi, disattiva e attiva, marcatori, tracce, copia la sequenza, annulla |
| Grafiche animate | Titoli, sottopancia, contatori, insegne al neon, forme 3D e altro, con sfondo trasparente |
| Effetti e transizioni | Li aggiunge, ne modifica le impostazioni, li anima |
| Capitoli YouTube | Legge quello che viene detto e scrive l'elenco dei capitoli |
| Momenti salienti | Trova i momenti migliori di una registrazione lunga |
| Immagini, suoni, video | Cerca file con licenza aperta e ti dice quali crediti devi indicare |
| File | Crea e legge Word, Excel, PDF, ZIP, immagini, video e audio |
| Progetto | Raccoglitori, sequenze, importazioni, tracce di sottotitoli, esportazione |
| Plugin | 55 plugin e pacchetti gratuiti di altri autori, da installare da un elenco nel pannello |

## Come si presenta

[![Voyager](../../assets/demo/documentary.gif)](https://pzxe.github.io/vibe-editor/)

Questo breve film è stato fatto dalla chat: testo, immagini, musica, titoli e transizioni, poi qualche breve messaggio di correzione. Fai clic sull'immagine per vedere il video con l'audio. [Fonti](../../assets/demo/CREDITS.md)

![Chat, Plugin, Impostazioni, Informazioni, Claude](../../assets/demo/tour.gif)

| Chat | Plugin |
|---|---|
| ![Chat](../../assets/screenshots/chat.png) | ![Plugin](../../assets/screenshots/plugins.png) |

| Impostazioni | Informazioni |
|---|---|
| ![Impostazioni](../../assets/screenshots/settings.png) | ![Informazioni](../../assets/screenshots/about.png) |

## Installazione

Ti servono Windows 10 o 11 (64 bit), Premiere Pro 26.3 o successivo, e Chrome o Edge per i sottotitoli e le grafiche.

1. Apri la [pagina delle Releases](https://github.com/pzxe/vibe-editor/releases) e scarica il file che termina con `setup.exe`.
2. Aprilo. Se Windows mostra un avviso, premi **Ulteriori informazioni**, poi **Esegui comunque**. Il programma di installazione non è ancora firmato, perché un certificato di firma costa denaro.
3. Lascia selezionato il pannello di Premiere e completa l'installazione.
4. Avvia Premiere, apri una copia del tuo progetto e scegli **Window > Extensions > Vibe Editor**.
5. Per i sottotitoli: apri le **Impostazioni** nel pannello e scarica una volta il riconoscimento vocale (591 MB). C'è anche un modello più lento e più preciso (3,1 GB).

Per rimuoverlo, usa Impostazioni di Windows > App.

## Collega Claude

Tutto si chiede in chat, e la chat ha bisogno di una di queste due cose:

- **La tua chiave API di Anthropic.** Premi il pulsante Claude in alto nel pannello e incolla la chiave. Anthropic ti addebita quello che usi. La chiave viene salvata cifrata sul tuo computer.
- **Il tuo Claude Code.** Seleziona la casella di Claude Code nel programma di installazione. Poi chiedi a Claude Code di modificare la tua timeline mentre Premiere e il pannello di Vibe Editor sono aperti.

Con Claude, i tuoi messaggi e le immagini, i testi e i dettagli della timeline di cui ha bisogno vengono inviati ad Anthropic.

## Cosa non sa ancora fare

- Funziona solo su Windows, e solo con Premiere Pro.
- La maggior parte non è ancora stata provata in un vero Premiere.
- Non può avviare la trascrizione di Premiere. Trascrivi in Premiere, salvi il file SRT e lo allei.
- I sottotitoli che seguono ogni parola usano una clip di testo per parola, quindi un video lungo ne contiene molte.
- Una sola parola di un altro colore dentro un testo non si vede ancora in Premiere.
- Non rimuove da solo le parole riempitive come «ehm».
- Niente maschere in movimento, ruote colore o sequenze annidate.
- Claude vede immagini fisse del tuo video e un'immagine dell'audio. Non guarda e non ascolta.
- Alcune azioni usano una parte di Premiere che Adobe non documenta, quindi un aggiornamento di Premiere può romperle. Puoi disattivarlo nelle Impostazioni.
- Le traduzioni sono state fatte da un'IA e non sono state controllate da madrelingua.

## Plugin di altri autori

La pagina Plugin rimanda al lavoro di queste persone. Grazie a:

[@fayewave](https://github.com/fayewave) · [@eusouored](https://github.com/eusouored) · [@kimichenn](https://github.com/kimichenn) · [@wabimochi](https://github.com/wabimochi) · [@Kuredew](https://github.com/Kuredew) · [@tmoroney](https://github.com/tmoroney) · [@SysAdminDoc](https://github.com/SysAdminDoc) · [@Bulka0a](https://github.com/Bulka0a) · [@theakilvijay](https://github.com/theakilvijay) · [@hughminhphan](https://github.com/hughminhphan) · [@gyroflow](https://github.com/gyroflow) · [@ntsc-rs](https://github.com/ntsc-rs) · [@lukaszomasta](https://github.com/lukaszomasta) · [@Kemerd](https://github.com/Kemerd) · [@werman](https://github.com/werman) · [@lucianodato](https://github.com/lucianodato) · [@ZL-Audio](https://github.com/ZL-Audio) · [@michaelwillis](https://github.com/michaelwillis) · [@surge-synthesizer](https://github.com/surge-synthesizer) · [@jerryuhoo](https://github.com/jerryuhoo) · [@mzuther](https://github.com/mzuther) · [@igorski](https://github.com/igorski) · [@Alex25820](https://github.com/Alex25820) · [@luciansofronie](https://github.com/luciansofronie) · [@eryukselaskar](https://github.com/eryukselaskar)

[L’elenco completo, con le licenze](../PLUGIN_CREDITS.md)

## Costruiscilo con noi

Vibe Editor è gratuito, il codice è aperto e c'è ancora molto da migliorare. Tutti sono benvenuti, sia che programmi sia che monti soltanto. Provalo e [dicci che cosa non ha funzionato](https://github.com/pzxe/vibe-editor/issues), scrivi un'idea, correggi una traduzione o modifica il codice. Puoi anche copiare il progetto e farne qualcosa di tuo. [Come contribuire](../../CONTRIBUTING.md)

## Aiuto e idee

Apri **Informazioni** nel pannello per segnalare un problema o inviare un'idea, oppure scrivi nella [pagina delle Issues](https://github.com/pzxe/vibe-editor/issues). Se Vibe Editor ti è utile, una stella aiuta altri a trovarlo.

[Guida per l'utente](../USER_GUIDE.md) · [Problemi e risposte](../TROUBLESHOOTING.md) · [Cosa è cambiato](../../CHANGELOG.md) · [Per sviluppatori](../DEVELOPMENT.md) · [Sicurezza](../../SECURITY.md) · [Contribuire](../../CONTRIBUTING.md)

## Licenza

[Apache License 2.0](../../LICENSE). Vibe Editor è un progetto indipendente. Non è creato, approvato o supportato da Adobe o Anthropic. Premiere Pro è un marchio di Adobe e Claude è un marchio di Anthropic. Ti serve un tuo Premiere Pro con licenza.
