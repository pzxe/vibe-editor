<p align="center"><img src="../../assets/brand/banner.png" alt="Vibe coding? Nahhhh. Vibe editing." width="100%"></p>

<h1 align="center">Vibe Editor</h1>

<p align="center"><b>Vibe coding? Nahhhh. Vibe editing.</b><br><b>Un assistant IA gratuit et open source, directement dans Adobe Premiere Pro.</b><br>Écrivez ce que vous voulez dans le chat et il modifie votre montage. Titres, sous-titres et mouvements restent du texte et des images clés de Premiere : vous pouvez donc les changer ensuite à la main.</p>

<p align="center"><a href="https://github.com/pzxe/vibe-editor/releases"><b>Télécharger pour Windows</b></a> · Version 0.3.0 · Gratuit · Apache-2.0</p>

[English](../../README.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [فارسی](README.fa.md) · [Français](README.fr.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Nederlands](README.nl.md) · [Polski](README.pl.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [ไทย](README.th.md) · [Türkçe](README.tr.md) · [اردو](README.ur.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-Hans.md) · [繁體中文](README.zh-Hant.md)

![Vibe Editor](../../assets/demo/edit.gif)

> **Version préliminaire. Lisez ceci d'abord.** Dans Premiere Pro 26.5.1, les coupes, les mouvements, les fondus enchaînés, le texte, les images, la musique et l'export ont fonctionné. Une grande partie du reste n'a été testée que sur un Premiere simulé. Travaillez sur une copie de votre projet et [dites-nous](https://github.com/pzxe/vibe-editor/issues) ce qui ne va pas. Les enregistrements de cette page ont été faits dans Premiere avec une version de développement où Claude répond par Claude Code. Dans la version à télécharger, le chat utilise votre propre clé d'API.

## Pourquoi Vibe Editor

Supprimer les silences, transformer la parole en sous-titres et nettoyer le son se vend souvent par abonnement mensuel. Ici, c'est gratuit.

- **Gratuit.** Pas d'abonnement, pas d'essai, pas de filigrane, pas de compte chez nous.
- **Modifiable.** Les titres et sous-titres sont du texte Premiere, les mouvements de simples images clés. Cliquez sur un élément et modifiez-le.
- **Sur votre ordinateur.** La reconnaissance vocale, la coupe des pauses, le nettoyage du son et les graphiques tournent sur votre propre ordinateur.
- **Annuler.** Chaque modification enregistre un point de restauration. Un seul appui annule tout le travail.
- **22 langues.** Y compris les langues qui s'écrivent de droite à gauche.
- **Ouvert.** Tout le code est ici. Chacun peut le lire, le vérifier et l'améliorer.

## Ce qu'il sait faire

| Outil | Ce qu'il fait |
|---|---|
| Chat | « Coupe les dix premières secondes », « zoome lentement sur ce clip », « déplace ça sur la deuxième piste » |
| Texte et titres | Du vrai texte Premiere avec police, couleur, position et mouvement |
| Couper les pauses | Repère les pauses silencieuses, les coupe et referme les trous |
| Sous-titres à partir des paroles | Vous choisissez qui écoute et l'apparence des sous-titres. Ils couvrent le clip sélectionné ou toute la timeline |
| Fichiers de sous-titres | Enregistre des fichiers SRT, prêts pour YouTube |
| Nettoyer le son | Moins de bruit de fond et un volume régulier. L'original est conservé, désactivé |
| Zooms et fondus | Zooms d'impact, zooms lents, fondus |
| Marquer les temps | Place un marqueur sur chaque temps fort ou son soudain |
| Montages courants | Couper à la tête de lecture, supprimer, désactiver et réactiver, marqueurs, pistes, copier la séquence, annuler |
| Graphiques animés | Titres, bandeaux, compteurs, enseignes au néon, formes 3D et plus, avec un fond transparent |
| Effets et transitions | Les ajoute, modifie leurs réglages, les anime |
| Chapitres YouTube | Lit ce qui est dit et écrit la liste des chapitres |
| Temps forts | Trouve les meilleurs moments d'un long enregistrement |
| Images, sons, vidéo | Cherche des fichiers sous licence libre et vous dit quelles mentions vous devez ajouter |
| Fichiers | Crée et lit Word, Excel, PDF, ZIP, images, vidéo et son |
| Projet | Chutiers, séquences, imports, pistes de sous-titres, export |
| Plugins | 55 plugins et packs gratuits d’autres créateurs, à installer depuis une liste dans le panneau |

## À quoi ça ressemble

[![Voyager](../../assets/demo/documentary.gif)](https://pzxe.github.io/vibe-editor/)

Ce court film a été fait depuis le chat : script, images, musique, titres et transitions, puis quelques courts messages de correction. Cliquez sur l'image pour voir la vidéo avec le son. [Sources](../../assets/demo/CREDITS.md)

![Chat, Plugins, Réglages, À propos, Claude](../../assets/demo/tour.gif)

| Chat | Plugins |
|---|---|
| ![Chat](../../assets/screenshots/chat.png) | ![Plugins](../../assets/screenshots/plugins.png) |

| Réglages | À propos |
|---|---|
| ![Réglages](../../assets/screenshots/settings.png) | ![À propos](../../assets/screenshots/about.png) |

## Installation

Il vous faut Windows 10 ou 11 (64 bits), Premiere Pro 26.3 ou plus récent, et Chrome ou Edge pour les sous-titres et les graphiques.

1. Ouvrez la [page des Releases](https://github.com/pzxe/vibe-editor/releases) et téléchargez le fichier qui se termine par `setup.exe`.
2. Ouvrez-le. Si Windows affiche un avertissement, cliquez sur **Informations complémentaires**, puis sur **Exécuter quand même**. L'installateur n'est pas encore signé, car un certificat de signature coûte de l'argent.
3. Laissez le panneau Premiere coché et terminez.
4. Lancez Premiere, ouvrez une copie de votre projet et choisissez **Window > Extensions > Vibe Editor**.
5. Pour les sous-titres : ouvrez les **Réglages** dans le panneau et téléchargez la reconnaissance vocale une fois (591 Mo). Un modèle plus lent et plus précis y est aussi proposé (3,1 Go).

Pour le désinstaller, utilisez Paramètres de Windows > Applications.

## Connecter Claude

Tout se demande dans le chat, et le chat a besoin de l’un de ces deux éléments :

- **Votre propre clé d'API Anthropic.** Appuyez sur le bouton Claude en haut du panneau et collez la clé. Anthropic vous facture ce que vous utilisez. La clé est stockée chiffrée sur votre ordinateur.
- **Votre propre Claude Code.** Cochez la case Claude Code dans l'installateur. Demandez ensuite à Claude Code de modifier votre timeline pendant que Premiere et le panneau Vibe Editor sont ouverts.

Avec Claude, vos messages ainsi que les images, le texte et les informations de timeline dont il a besoin sont envoyés à Anthropic.

## Ce qu'il ne sait pas encore faire

- Il ne fonctionne que sous Windows, et seulement avec Premiere Pro.
- La plus grande partie n'a pas encore été testée dans un vrai Premiere.
- Il ne peut pas lancer la transcription propre à Premiere. Vous transcrivez dans Premiere, enregistrez le fichier SRT et le joignez.
- Les sous-titres qui suivent chaque mot utilisent un clip de texte par mot : une longue vidéo en contient donc beaucoup.
- Un seul mot d'une autre couleur dans un texte ne s'affiche pas encore dans Premiere.
- Il ne supprime pas tout seul les mots de remplissage comme « euh ».
- Pas de masques animés, de roues chromatiques ni de séquences imbriquées.
- Claude voit des images fixes de votre vidéo et une image du son. Il ne regarde pas et n'écoute pas.
- Certaines actions utilisent une partie de Premiere que Adobe ne documente pas ; une mise à jour de Premiere peut donc les casser. Vous pouvez désactiver cela dans les Réglages.
- Les traductions ont été faites par une IA et n'ont pas été vérifiées par des locuteurs natifs.

## Plugins d’autres créateurs

La page Plugins renvoie au travail de ces personnes. Merci à :

[@fayewave](https://github.com/fayewave) · [@eusouored](https://github.com/eusouored) · [@kimichenn](https://github.com/kimichenn) · [@wabimochi](https://github.com/wabimochi) · [@Kuredew](https://github.com/Kuredew) · [@tmoroney](https://github.com/tmoroney) · [@SysAdminDoc](https://github.com/SysAdminDoc) · [@Bulka0a](https://github.com/Bulka0a) · [@theakilvijay](https://github.com/theakilvijay) · [@hughminhphan](https://github.com/hughminhphan) · [@gyroflow](https://github.com/gyroflow) · [@ntsc-rs](https://github.com/ntsc-rs) · [@lukaszomasta](https://github.com/lukaszomasta) · [@Kemerd](https://github.com/Kemerd) · [@werman](https://github.com/werman) · [@lucianodato](https://github.com/lucianodato) · [@ZL-Audio](https://github.com/ZL-Audio) · [@michaelwillis](https://github.com/michaelwillis) · [@surge-synthesizer](https://github.com/surge-synthesizer) · [@jerryuhoo](https://github.com/jerryuhoo) · [@mzuther](https://github.com/mzuther) · [@igorski](https://github.com/igorski) · [@Alex25820](https://github.com/Alex25820) · [@luciansofronie](https://github.com/luciansofronie) · [@eryukselaskar](https://github.com/eryukselaskar)

[La liste complète, avec les licences](../PLUGIN_CREDITS.md)

## Venez le construire avec nous

Vibe Editor est gratuit, son code est ouvert et il reste beaucoup à améliorer. Tout le monde est bienvenu, que vous codiez ou que vous montiez seulement. Essayez-le et [dites-nous ce qui a cassé](https://github.com/pzxe/vibe-editor/issues), notez une idée, corrigez une traduction ou modifiez le code. Vous pouvez aussi copier le projet et en faire le vôtre. [Comment contribuer](../../CONTRIBUTING.md)

## Aide et idées

Ouvrez **À propos** dans le panneau pour signaler un problème ou envoyer une idée, ou écrivez sur la [page des Issues](https://github.com/pzxe/vibe-editor/issues). Si Vibe Editor vous aide, une étoile aide d'autres personnes à le trouver.

[Guide de l'utilisateur](../USER_GUIDE.md) · [Problèmes et réponses](../TROUBLESHOOTING.md) · [Ce qui a changé](../../CHANGELOG.md) · [Pour les développeurs](../DEVELOPMENT.md) · [Sécurité](../../SECURITY.md) · [Contribuer](../../CONTRIBUTING.md)

## Licence

[Apache License 2.0](../../LICENSE). Vibe Editor est un projet indépendant. Il n'est ni créé, ni approuvé, ni soutenu par Adobe ou Anthropic. Premiere Pro est une marque d'Adobe, et Claude est une marque d'Anthropic. Vous avez besoin de votre propre licence Premiere Pro.
