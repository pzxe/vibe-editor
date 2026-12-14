<p align="center"><img src="../../assets/brand/banner.png" alt="Vibe coding? Nahhhh. Vibe editing." width="100%"></p>

<h1 align="center">Vibe Editor</h1>

<p align="center"><b>Vibe coding? Nahhhh. Vibe editing.</b><br><b>Darmowy asystent AI o otwartym kodzie, działający wewnątrz Adobe Premiere Pro.</b><br>Napisz na czacie, czego chcesz, a program zmontuje to na twojej osi czasu. Tytuły, napisy i ruch pozostają tekstem i klatkami kluczowymi Premiere, więc potem możesz je zmienić ręcznie.</p>

<p align="center"><a href="https://github.com/pzxe/vibe-editor/releases"><b>Pobierz dla Windows</b></a> · Wersja 0.3.0 · Za darmo · Apache-2.0</p>

[English](../../README.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [فارسی](README.fa.md) · [Français](README.fr.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Nederlands](README.nl.md) · [Polski](README.pl.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [ไทย](README.th.md) · [Türkçe](README.tr.md) · [اردو](README.ur.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-Hans.md) · [繁體中文](README.zh-Hant.md)

![Vibe Editor](../../assets/demo/edit.gif)

> **Wczesna wersja. Najpierw to przeczytaj.** W Premiere Pro 26.5.1 zadziałały cięcia, ruch, przenikanie, tekst, obrazy, muzyka i eksport. Dużą część reszty sprawdzono tylko na symulowanym Premiere. Pracuj na kopii projektu i [daj nam znać](https://github.com/pzxe/vibe-editor/issues), co nie działa. Nagrania na tej stronie powstały w Premiere w wersji deweloperskiej, w której Claude odpowiada przez Claude Code. W wersji do pobrania czat używa twojego własnego klucza API.

## Dlaczego Vibe Editor

Wycinanie ciszy, zamiana mowy na napisy i czyszczenie dźwięku to często płatny abonament. Tutaj są za darmo.

- **Za darmo.** Bez subskrypcji, bez okresu próbnego, bez znaku wodnego, bez konta u nas.
- **Do zmiany.** Tytuły i napisy to tekst Premiere, a ruch to zwykłe klatki kluczowe. Kliknij dowolny element i edytuj.
- **Na Twoim komputerze.** Rozpoznawanie mowy, wycinanie pauz, czyszczenie dźwięku i grafika działają na Twoim własnym komputerze.
- **Cofanie.** Każda zmiana zapisuje punkt przywracania. Jedno naciśnięcie cofa całe zadanie.
- **22 języki.** W tym języki pisane od prawej do lewej.
- **Otwarty.** Cały kod jest tutaj. Każdy może go przeczytać, sprawdzić i ulepszyć.

## Co potrafi

| Narzędzie | Co robi |
|---|---|
| Czat | „Wytnij pierwsze dziesięć sekund”, „powoli przybliż ten klip”, „przenieś to na drugą ścieżkę” |
| Tekst i tytuły | Prawdziwy tekst Premiere z czcionką, kolorem, położeniem i ruchem |
| Wytnij pauzy | Znajduje ciche pauzy, wycina je i zamyka luki |
| Napisy z mowy | Wybierasz, kto słucha i jak wyglądają napisy. Obejmują zaznaczony klip lub całą oś czasu |
| Pliki z napisami | Zapisuje pliki SRT, gotowe dla YouTube |
| Oczyść dźwięk | Mniej szumu w tle i wyrównana głośność. Oryginał zostaje zachowany, wyłączony |
| Przybliżenia i zanikanie | Szybkie przybliżenia, powolne przybliżenia, zanikanie |
| Oznacz uderzenia | Stawia znacznik na każdym uderzeniu rytmu lub nagłym dźwięku |
| Codzienna edycja | Cięcie w miejscu kursora, usuwanie, wyłączanie i włączanie, znaczniki, ścieżki, kopiowanie sekwencji, cofanie |
| Animowana grafika | Tytuły, paski z nazwiskiem, liczniki, neony, bryły 3D i więcej, z przezroczystym tłem |
| Efekty i przejścia | Dodaje je, zmienia ich ustawienia, animuje |
| Rozdziały YouTube | Czyta, co jest mówione, i pisze listę rozdziałów |
| Najlepsze momenty | Znajduje najlepsze fragmenty długiego nagrania |
| Obrazy, dźwięki, wideo | Szuka plików na otwartych licencjach i mówi, jakie informacje o autorstwie musisz podać |
| Pliki | Tworzy i czyta Word, Excel, PDF, ZIP, obrazy, wideo i dźwięk |
| Projekt | Segregatory, sekwencje, importy, ścieżki napisów, eksport |
| Wtyczki | 55 darmowych wtyczek i pakietów innych twórców, instalowanych z listy w panelu |

## Jak to wygląda

[![Voyager](../../assets/demo/documentary.gif)](https://pzxe.github.io/vibe-editor/)

Ten krótki film powstał na czacie: scenariusz, obrazy, muzyka, tytuły i przejścia, a potem kilka krótkich wiadomości z poprawkami. Kliknij obraz, aby zobaczyć film z dźwiękiem. [Źródła](../../assets/demo/CREDITS.md)

![Czat, Wtyczki, Ustawienia, O programie, Claude](../../assets/demo/tour.gif)

| Czat | Wtyczki |
|---|---|
| ![Czat](../../assets/screenshots/chat.png) | ![Wtyczki](../../assets/screenshots/plugins.png) |

| Ustawienia | O programie |
|---|---|
| ![Ustawienia](../../assets/screenshots/settings.png) | ![O programie](../../assets/screenshots/about.png) |

## Instalacja

Potrzebujesz Windows 10 lub 11 (64-bitowego), Premiere Pro 26.3 lub nowszego oraz Chrome albo Edge do napisów i grafiki.

1. Otwórz [stronę Releases](https://github.com/pzxe/vibe-editor/releases) i pobierz plik kończący się na `setup.exe`.
2. Uruchom go. Jeśli Windows pokaże ostrzeżenie, kliknij **Więcej informacji**, a potem **Uruchom mimo to**. Instalator nie jest jeszcze podpisany, bo certyfikat do podpisywania kosztuje.
3. Zostaw zaznaczony panel Premiere i dokończ instalację.
4. Uruchom Premiere, otwórz kopię swojego projektu i wybierz **Window > Extensions > Vibe Editor**.
5. Do napisów: otwórz **Ustawienia** w panelu i pobierz raz rozpoznawanie mowy (591 MB). Jest tam też wolniejszy i dokładniejszy model (3,1 GB).

Aby go usunąć, użyj Ustawień Windows > Aplikacje.

## Połącz Claude

O wszystko prosisz na czacie, a czat potrzebuje jednej z tych dwóch rzeczy:

- **Własny klucz API Anthropic.** Naciśnij przycisk Claude na górze panelu i wklej klucz. Anthropic rozlicza Cię za to, z czego korzystasz. Klucz jest przechowywany na Twoim komputerze w postaci zaszyfrowanej.
- **Własny Claude Code.** Zaznacz w instalatorze pole Claude Code. Potem poproś Claude Code o edycję osi czasu, gdy Premiere i panel Vibe Editor są otwarte.

Gdy używasz Claude, Twoje wiadomości oraz obrazy, tekst i szczegóły osi czasu, których potrzebuje, trafiają do Anthropic.

## Czego jeszcze nie potrafi

- Działa tylko w Windows i tylko z Premiere Pro.
- Większość funkcji nie była jeszcze testowana w prawdziwym Premiere.
- Nie potrafi uruchomić wbudowanej transkrypcji Premiere. Transkrybujesz w Premiere, zapisujesz plik SRT i dołączasz go.
- Napisy podążające za każdym słowem używają jednego klipu tekstowego na słowo, więc długi film ma ich bardzo dużo.
- Jedno słowo w innym kolorze wewnątrz tekstu nie jest jeszcze widoczne w Premiere.
- Sam nie usuwa słów-wypełniaczy, takich jak „yyy”.
- Brak ruchomych masek, kół kolorów i zagnieżdżonych sekwencji.
- Claude widzi nieruchome obrazy z Twojego wideo oraz obraz dźwięku. Nie ogląda ani nie słucha.
- Niektóre działania korzystają z części Premiere, której Adobe nie dokumentuje, więc aktualizacja Premiere może je zepsuć. Możesz to wyłączyć w Ustawieniach.
- Tłumaczenia zostały wykonane przez AI i nie sprawdzili ich native speakerzy.

## Wtyczki innych twórców

Strona z wtyczkami prowadzi do prac tych osób. Dziękujemy:

[@fayewave](https://github.com/fayewave) · [@eusouored](https://github.com/eusouored) · [@kimichenn](https://github.com/kimichenn) · [@wabimochi](https://github.com/wabimochi) · [@Kuredew](https://github.com/Kuredew) · [@tmoroney](https://github.com/tmoroney) · [@SysAdminDoc](https://github.com/SysAdminDoc) · [@Bulka0a](https://github.com/Bulka0a) · [@theakilvijay](https://github.com/theakilvijay) · [@hughminhphan](https://github.com/hughminhphan) · [@gyroflow](https://github.com/gyroflow) · [@ntsc-rs](https://github.com/ntsc-rs) · [@lukaszomasta](https://github.com/lukaszomasta) · [@Kemerd](https://github.com/Kemerd) · [@werman](https://github.com/werman) · [@lucianodato](https://github.com/lucianodato) · [@ZL-Audio](https://github.com/ZL-Audio) · [@michaelwillis](https://github.com/michaelwillis) · [@surge-synthesizer](https://github.com/surge-synthesizer) · [@jerryuhoo](https://github.com/jerryuhoo) · [@mzuther](https://github.com/mzuther) · [@igorski](https://github.com/igorski) · [@Alex25820](https://github.com/Alex25820) · [@luciansofronie](https://github.com/luciansofronie) · [@eryukselaskar](https://github.com/eryukselaskar)

[Pełna lista z licencjami](../PLUGIN_CREDITS.md)

## Twórz go z nami

Vibe Editor jest darmowy, jego kod jest otwarty i wiele można jeszcze poprawić. Zapraszamy wszystkich, także osoby, które tylko montują. Wypróbuj go i [napisz, co nie zadziałało](https://github.com/pzxe/vibe-editor/issues), zapisz pomysł, popraw tłumaczenie albo zmień kod. Możesz też skopiować projekt i zrobić z niego coś własnego. [Jak pomóc](../../CONTRIBUTING.md)

## Pomoc i pomysły

Otwórz **O programie** w panelu, aby zgłosić problem lub wysłać pomysł, albo napisz na [stronie Issues](https://github.com/pzxe/vibe-editor/issues). Jeśli Vibe Editor Ci pomaga, gwiazdka pomoże innym go znaleźć.

[Podręcznik użytkownika](../USER_GUIDE.md) · [Problemy i odpowiedzi](../TROUBLESHOOTING.md) · [Co się zmieniło](../../CHANGELOG.md) · [Dla programistów](../DEVELOPMENT.md) · [Bezpieczeństwo](../../SECURITY.md) · [Jak pomóc w rozwoju](../../CONTRIBUTING.md)

## Licencja

[Apache License 2.0](../../LICENSE). Vibe Editor to niezależny projekt. Nie jest tworzony, popierany ani wspierany przez Adobe ani Anthropic. Premiere Pro jest znakiem towarowym Adobe, a Claude jest znakiem towarowym Anthropic. Potrzebujesz własnego, licencjonowanego Premiere Pro.
