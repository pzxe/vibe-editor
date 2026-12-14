<p align="center"><img src="../../assets/brand/banner.png" alt="Vibe coding? Nahhhh. Vibe editing." width="100%"></p>

<h1 align="center">Vibe Editor</h1>

<p align="center"><b>Vibe coding? Nahhhh. Vibe editing.</b><br><b>Adobe Premiere Pro 內建的免費開源 AI 助理。</b><br>在聊天中寫下你想要的，它就會剪輯你的時間軸。標題、字幕和動態仍然是 Premiere 自己的文字和關鍵影格，之後你可以親手修改。</p>

<p align="center"><a href="https://github.com/pzxe/vibe-editor/releases"><b>下載 Windows 版</b></a> · 版本 0.3.0 · 免費 · Apache-2.0</p>

[English](../../README.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [فارسی](README.fa.md) · [Français](README.fr.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Nederlands](README.nl.md) · [Polski](README.pl.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [ไทย](README.th.md) · [Türkçe](README.tr.md) · [اردو](README.ur.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-Hans.md) · [繁體中文](README.zh-Hant.md)

![Vibe Editor](../../assets/demo/edit.gif)

> **早期版本，請先閱讀。** 在 Premiere Pro 26.5.1 中，剪切、動態、交叉溶解、文字、圖片、音樂和匯出都已成功運作。其餘的許多功能只在模擬的 Premiere 上測試過。請在專案副本上操作，有問題請[告訴我們](https://github.com/pzxe/vibe-editor/issues)。本頁的錄影是在 Premiere 裡用開發版錄製的，其中 Claude 透過 Claude Code 回答。下載版的聊天使用你自己的 API 金鑰。

## 為什麼選擇 Vibe Editor

剪掉靜音、把語音變成字幕、清理聲音，這些常常按月收費。在這裡是免費的。

- **免費。** 不用訂閱，沒有試用期，沒有浮水印，也不需要我們的帳號。
- **可以再改。** 標題和字幕是 Premiere 文字，動態是一般的關鍵影格。點一下就能編輯。
- **在你的電腦上執行。** 語音辨識、停頓剪切、聲音清理和圖形製作都在你自己的電腦上完成。
- **可復原。** 每次變更都會儲存一個還原點，一鍵即可撤回整項操作。
- **22 種語言。** 包括由右至左書寫的語言。
- **開放。** 所有程式碼都在這裡，任何人都可以閱讀、檢查和改進。

## 能做什麼

| 工具 | 功能 |
|---|---|
| 對話 | 「剪掉前十秒」「慢慢放大這個片段」「把這個移到第二條軌道」 |
| 文字和標題 | 真正的 Premiere 文字，帶有字型、顏色、位置和動態 |
| 剪掉停頓 | 找出無聲的停頓，剪掉並合起空隙 |
| 依語音產生字幕 | 由你選擇由誰來聽寫，以及字幕的樣式。可用於所選片段或整條時間軸 |
| 儲存字幕 | 儲存 SRT 檔案，可直接用於 YouTube |
| 清理聲音 | 降低背景雜訊，讓音量均衡。原始音訊會保留，但處於關閉狀態 |
| 縮放與淡化 | 快速推近、緩慢縮放、淡入淡出 |
| 標記節拍 | 在每個節拍或突然出現的聲音處加上標記 |
| 日常編輯 | 在播放指標處切開、刪除、關閉與開啟、標記、軌道、複製序列、復原 |
| 動態圖形 | 標題、下三分之一字幕條、計數器、霓虹燈招牌、3D 形狀等，背景透明 |
| 效果與轉場 | 加入、修改設定、製作動畫 |
| YouTube 章節 | 讀取說話內容，寫出章節清單 |
| 精彩片段 | 從長錄影中找出最精彩的時刻 |
| 圖片、聲音、影片 | 搜尋開放授權的檔案，並告訴你需要標示的版權資訊 |
| 檔案 | 製作和讀取 Word、Excel、PDF、ZIP、圖片、影片和聲音檔案 |
| 專案 | 素材箱、序列、匯入、字幕軌道、匯出 |
| 外掛 | 55 個由其他作者製作的免費外掛和素材包，在面板內的清單中安裝 |

## 畫面長什麼樣

[![Voyager](../../assets/demo/documentary.gif)](https://pzxe.github.io/vibe-editor/)

這部短片是在聊天中做出來的：腳本、圖片、音樂、標題和轉場，之後又用幾則簡短的訊息做了修改。點擊圖片觀看有聲影片。 [來源](../../assets/demo/CREDITS.md)

![對話, 外掛, 設定, 關於, Claude](../../assets/demo/tour.gif)

| 對話 | 外掛 |
|---|---|
| ![對話](../../assets/screenshots/chat.png) | ![外掛](../../assets/screenshots/plugins.png) |

| 設定 | 關於 |
|---|---|
| ![設定](../../assets/screenshots/settings.png) | ![關於](../../assets/screenshots/about.png) |

## 安裝

你需要 Windows 10 或 11（64 位元）、Premiere Pro 26.3 或更新版本，以及用於字幕和圖形的 Chrome 或 Edge。

1. 開啟 [Releases 頁面](https://github.com/pzxe/vibe-editor/releases)，下載以 `setup.exe` 結尾的檔案。
2. 開啟它。如果 Windows 跳出警告，請按 **其他資訊**，再按 **仍要執行**。安裝程式目前還沒有簽章，因為簽章憑證需要付費。
3. 保持勾選 Premiere 面板，完成安裝。
4. 啟動 Premiere，開啟專案副本，然後選擇 **Window > Extensions > Vibe Editor**。
5. 如要使用字幕：在面板中開啟 **設定**，下載一次語音辨識（591 MB）。那裡還有一個較慢但更準確的模型（3.1 GB）。

如需移除，請使用 Windows 的 設定 > 應用程式。

## 連接 Claude

一切都在聊天中提出，而聊天需要以下兩者之一：

- **你自己的 Anthropic API 金鑰。** 按下面板頂端的 Claude 按鈕，貼上金鑰。費用由 Anthropic 依你的用量向你收取。金鑰會加密儲存在你的電腦上。
- **你自己的 Claude Code。** 在安裝程式中勾選 Claude Code 的選項。然後在 Premiere 和 Vibe Editor 面板都已開啟的情況下，請 Claude Code 幫你編輯時間軸。

使用 Claude 時，你的訊息，以及它需要的圖片、文字和時間軸資訊會傳送給 Anthropic。

## 目前還做不到的事

- 只能在 Windows 上執行，而且只能搭配 Premiere Pro 使用。
- 大部分功能還沒有在真實的 Premiere 中測試過。
- 無法啟動 Premiere 內建的語音轉文字。你需要先在 Premiere 中轉寫，儲存為 SRT 檔案，再把它附上。
- 逐詞跟隨的字幕每個詞用一個文字剪輯，所以長影片會有非常多的剪輯。
- 文字中單獨一個詞換顏色，目前在 Premiere 裡還顯示不出來。
- 不會自動去掉「嗯」「呃」這類贅詞。
- 不支援移動的遮色片、色輪和巢狀序列。
- Claude 看到的只是影片的靜態畫面和聲音的圖像，它不會觀看影片，也聽不到聲音。
- 有些操作用到了 Adobe 沒有公開說明的 Premiere 功能，所以 Premiere 更新後可能失效。你可以在設定中關閉這項功能。
- 各語言的翻譯由 AI 完成，尚未經過母語人士校對。

## 其他作者的外掛

外掛頁面指向以下各位的作品。感謝：

[@fayewave](https://github.com/fayewave) · [@eusouored](https://github.com/eusouored) · [@kimichenn](https://github.com/kimichenn) · [@wabimochi](https://github.com/wabimochi) · [@Kuredew](https://github.com/Kuredew) · [@tmoroney](https://github.com/tmoroney) · [@SysAdminDoc](https://github.com/SysAdminDoc) · [@Bulka0a](https://github.com/Bulka0a) · [@theakilvijay](https://github.com/theakilvijay) · [@hughminhphan](https://github.com/hughminhphan) · [@gyroflow](https://github.com/gyroflow) · [@ntsc-rs](https://github.com/ntsc-rs) · [@lukaszomasta](https://github.com/lukaszomasta) · [@Kemerd](https://github.com/Kemerd) · [@werman](https://github.com/werman) · [@lucianodato](https://github.com/lucianodato) · [@ZL-Audio](https://github.com/ZL-Audio) · [@michaelwillis](https://github.com/michaelwillis) · [@surge-synthesizer](https://github.com/surge-synthesizer) · [@jerryuhoo](https://github.com/jerryuhoo) · [@mzuther](https://github.com/mzuther) · [@igorski](https://github.com/igorski) · [@Alex25820](https://github.com/Alex25820) · [@luciansofronie](https://github.com/luciansofronie) · [@eryukselaskar](https://github.com/eryukselaskar)

[附授權條款的完整清單](../PLUGIN_CREDITS.md)

## 一起來開發

Vibe Editor 免費，程式碼開放，還有很多地方可以改進。無論你寫程式還是只做剪輯，都歡迎參與。試用後[告訴我們哪裡出了問題](https://github.com/pzxe/vibe-editor/issues)，寫下一個想法，修正翻譯，或者修改程式碼。你也可以複製這個專案，做成自己的工具。[如何參與](../../CONTRIBUTING.md)

## 說明與建議

在面板中開啟 **關於**，即可回報問題或提出建議，也可以在 [Issues 頁面](https://github.com/pzxe/vibe-editor/issues)留言。如果 Vibe Editor 對你有幫助，按個星號能讓更多人找到它。

[使用者指南](../USER_GUIDE.md) · [問題與解答](../TROUBLESHOOTING.md) · [更新紀錄](../../CHANGELOG.md) · [開發者文件](../DEVELOPMENT.md) · [安全性](../../SECURITY.md) · [參與貢獻](../../CONTRIBUTING.md)

## 授權條款

[Apache License 2.0](../../LICENSE)。Vibe Editor 是一個獨立專案，並非由 Adobe 或 Anthropic 製作、認可或提供支援。Premiere Pro 是 Adobe 的商標，Claude 是 Anthropic 的商標。你需要自備正版授權的 Premiere Pro。
