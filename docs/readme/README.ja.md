<p align="center"><img src="../../assets/brand/banner.png" alt="Vibe coding? Nahhhh. Vibe editing." width="100%"></p>

<h1 align="center">Vibe Editor</h1>

<p align="center"><b>Vibe coding? Nahhhh. Vibe editing.</b><br><b>Adobe Premiere Pro の中で使える、無料のオープンソース AI アシスタント。</b><br>チャットにしてほしいことを書くと、タイムラインを編集します。タイトル、字幕、動きは Premiere 自身のテキストとキーフレームのままなので、あとから手で変更できます。</p>

<p align="center"><a href="https://github.com/pzxe/vibe-editor/releases"><b>Windows 版をダウンロード</b></a> · バージョン 0.3.0 · 無料 · Apache-2.0</p>

[English](../../README.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [فارسی](README.fa.md) · [Français](README.fr.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Nederlands](README.nl.md) · [Polski](README.pl.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [ไทย](README.th.md) · [Türkçe](README.tr.md) · [اردو](README.ur.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-Hans.md) · [繁體中文](README.zh-Hant.md)

![Vibe Editor](../../assets/demo/edit.gif)

> **初期バージョンです。最初にお読みください。** Premiere Pro 26.5.1 では、カット、動き、クロスディゾルブ、テキスト、画像、音楽、書き出しが動作しました。それ以外の多くは、模擬の Premiere でしか試していません。プロジェクトのコピーで作業し、問題があれば[お知らせください](https://github.com/pzxe/vibe-editor/issues)。このページの録画は Premiere の中で、Claude が Claude Code を通して答える開発版を使って撮影しました。ダウンロード版のチャットは、ご自身の API キーを使います。

## Vibe Editor を使う理由

無音のカット、音声からの字幕作成、音の掃除は、月額制で売られていることがよくあります。ここでは無料です。

- **無料。** サブスクリプションも、お試し期間も、透かしも、私たちのアカウントも要りません。
- **あとから変更できる。** タイトルと字幕は Premiere のテキスト、動きは普通のキーフレームです。クリックして編集できます。
- **お使いのパソコンで処理。** 音声認識、間のカット、音声のクリーンアップ、グラフィックの作成は、すべてお使いのパソコン上で行われます。
- **元に戻せる。** 変更のたびに復元ポイントを保存します。ボタン1つで作業全体を取り消せます。
- **22 言語に対応。** 右から左に書く言語も含みます。
- **オープン。** コードはすべてここにあります。誰でも読み、確認し、改善できます。

## できること

| ツール | できること |
|---|---|
| チャット | 「最初の10秒をカットして」「このクリップをゆっくりズームインして」「これを2番目のトラックに移して」 |
| テキストとタイトル | フォント、色、位置、動きのある本物の Premiere テキスト |
| 間をカット | 無音の間を見つけてカットし、空いた部分を詰めます |
| 音声からキャプションを作成 | 聞き取りに使うものとキャプションの見た目を選びます。選択したクリップ、またはタイムライン全体が対象です |
| 字幕を保存 | YouTube にそのまま使える SRT ファイルを保存します |
| 音声をきれいにする | 背景ノイズを減らし、音量をそろえます。元の音声は無効にして残します |
| ズームとフェード | パンチインズーム、ゆっくりしたズーム、フェード |
| ビートにマーク | ビートや突然の音ごとにマーカーを付けます |
| 日常の編集 | 再生ヘッドの位置でカット、削除、無効化と有効化、マーカー、トラック、シーケンスのコピー、取り消し |
| アニメーショングラフィック | タイトル、ローワーサード、カウンター、ネオンサイン、3D シェイプなどを、背景透明で作成します |
| エフェクトとトランジション | 追加し、設定を変え、アニメーションを付けます |
| YouTube チャプター | 話している内容を読み取り、チャプターの一覧を書きます |
| ハイライト | 長い録画から最良の場面を見つけます |
| 画像、サウンド、動画 | オープンライセンスのファイルを検索し、表記が必要なクレジットを教えます |
| ファイル | Word、Excel、PDF、ZIP、画像、動画、音声を作成・読み取りします |
| プロジェクト | ビン、シーケンス、読み込み、キャプショントラック、書き出し |
| プラグイン | ほかの作者による無料のプラグインとパック 55 個を、パネル内の一覧からインストール |

## 画面のようす

[![Voyager](../../assets/demo/documentary.gif)](https://pzxe.github.io/vibe-editor/)

この短い映像はチャットから作りました。台本、画像、音楽、タイトル、トランジションのあと、短いメッセージで何度か修正しています。画像をクリックすると音声付きの動画が見られます。 [出典](../../assets/demo/CREDITS.md)

![チャット, プラグイン, 設定, 情報, Claude](../../assets/demo/tour.gif)

| チャット | プラグイン |
|---|---|
| ![チャット](../../assets/screenshots/chat.png) | ![プラグイン](../../assets/screenshots/plugins.png) |

| 設定 | 情報 |
|---|---|
| ![設定](../../assets/screenshots/settings.png) | ![情報](../../assets/screenshots/about.png) |

## インストール

Windows 10 または 11(64 ビット)、Premiere Pro 26.3 以降、そしてキャプションとグラフィックのための Chrome または Edge が必要です。

1. [Releases ページ](https://github.com/pzxe/vibe-editor/releases)を開き、`setup.exe` で終わるファイルをダウンロードします。
2. ファイルを開きます。Windows に警告が表示されたら、 **詳細情報** を押し、続けて **実行** を押します。署名用の証明書には費用がかかるため、インストーラーにはまだ署名がありません。
3. Premiere パネルのチェックを入れたまま、インストールを完了します。
4. Premiere を起動し、プロジェクトのコピーを開いて、 **Window > Extensions > Vibe Editor** を選びます。
5. キャプションを使う場合は、パネルの **設定** を開き、音声認識を一度ダウンロードします(591 MB)。より遅いものの、より正確なモデルもあります(3.1 GB)。

削除するには、Windows の 設定 > アプリ を使います。

## Claude をつなぐ

すべてチャットで頼みます。チャットには次のどちらかが必要です。

- **ご自身の Anthropic API キー。** パネル上部の Claude ボタンを押し、キーを貼り付けます。料金は使った分だけ Anthropic から請求されます。キーは暗号化してお使いのパソコンに保存されます。
- **ご自身の Claude Code。** インストーラーで Claude Code のチェックボックスを入れます。その後、Premiere と Vibe Editor パネルを開いた状態で、Claude Code にタイムラインの編集を頼みます。

Claude を使うと、あなたのメッセージと、Claude が必要とする画像、テキスト、タイムラインの詳細が Anthropic に送られます。

## まだできないこと

- Windows でのみ動作し、Premiere Pro でのみ使えます。
- ほとんどの機能は、まだ本物の Premiere でテストしていません。
- Premiere 自身の文字起こしは開始できません。Premiere で文字起こしをして SRT ファイルを保存し、それを添付してください。
- 単語ごとに追いかける字幕は 1 語につき 1 つのテキストクリップを使うため、長い動画ではクリップがとても多くなります。
- テキストの中の 1 語だけを別の色にしても、Premiere ではまだ表示されません。
- 「えー」などのつなぎ言葉を自動では削除しません。
- 動くマスク、カラーホイール、ネストされたシーケンスには対応していません。
- Claude が見られるのは、動画の静止画と音の画像だけです。動画を再生して見たり、音を聞いたりはしません。
- 一部の操作は、Adobe が公開していない Premiere の機能を使うため、Premiere のアップデートで動かなくなることがあります。この機能は設定でオフにできます。
- 翻訳は AI によるもので、ネイティブスピーカーによる確認はまだ行われていません。

## ほかの作者のプラグイン

プラグインのページは、次の方々の作品を紹介しています。ありがとうございます。

[@fayewave](https://github.com/fayewave) · [@eusouored](https://github.com/eusouored) · [@kimichenn](https://github.com/kimichenn) · [@wabimochi](https://github.com/wabimochi) · [@Kuredew](https://github.com/Kuredew) · [@tmoroney](https://github.com/tmoroney) · [@SysAdminDoc](https://github.com/SysAdminDoc) · [@Bulka0a](https://github.com/Bulka0a) · [@theakilvijay](https://github.com/theakilvijay) · [@hughminhphan](https://github.com/hughminhphan) · [@gyroflow](https://github.com/gyroflow) · [@ntsc-rs](https://github.com/ntsc-rs) · [@lukaszomasta](https://github.com/lukaszomasta) · [@Kemerd](https://github.com/Kemerd) · [@werman](https://github.com/werman) · [@lucianodato](https://github.com/lucianodato) · [@ZL-Audio](https://github.com/ZL-Audio) · [@michaelwillis](https://github.com/michaelwillis) · [@surge-synthesizer](https://github.com/surge-synthesizer) · [@jerryuhoo](https://github.com/jerryuhoo) · [@mzuther](https://github.com/mzuther) · [@igorski](https://github.com/igorski) · [@Alex25820](https://github.com/Alex25820) · [@luciansofronie](https://github.com/luciansofronie) · [@eryukselaskar](https://github.com/eryukselaskar)

[ライセンス付きの全リスト](../PLUGIN_CREDITS.md)

## 一緒に作りませんか

Vibe Editor は無料で、コードは公開されています。改善できるところはまだたくさんあります。コードを書く人も、編集だけをする人も、どなたでも歓迎します。試して[うまくいかなかったことを知らせる](https://github.com/pzxe/vibe-editor/issues)、アイデアを書く、翻訳を直す、コードを変える、どれでも助かります。プロジェクトをコピーして、自分のものを作っても構いません。[参加のしかた](../../CONTRIBUTING.md)

## ヘルプとご意見

パネルの **情報** を開くと、問題の報告やご意見の送信ができます。[Issues ページ](https://github.com/pzxe/vibe-editor/issues)に書き込むこともできます。Vibe Editor が役に立ったら、スターを付けていただけると、ほかの人が見つけやすくなります。

[ユーザーガイド](../USER_GUIDE.md) · [困ったときは](../TROUBLESHOOTING.md) · [変更履歴](../../CHANGELOG.md) · [開発者向け](../DEVELOPMENT.md) · [セキュリティ](../../SECURITY.md) · [コントリビュート](../../CONTRIBUTING.md)

## ライセンス

[Apache License 2.0](../../LICENSE)。Vibe Editor は独立したプロジェクトです。Adobe や Anthropic が作成、承認、サポートしているものではありません。Premiere Pro は Adobe の商標、Claude は Anthropic の商標です。正規ライセンスの Premiere Pro は、ご自身でご用意ください。
