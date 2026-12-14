<p align="center"><img src="../../assets/brand/banner.png" alt="Vibe coding? Nahhhh. Vibe editing." width="100%"></p>

<h1 align="center">Vibe Editor</h1>

<p align="center"><b>Vibe coding? Nahhhh. Vibe editing.</b><br><b>Adobe Premiere Pro 内置的免费开源 AI 助手。</b><br>在聊天中写下你想要的，它就会编辑你的时间轴。标题、字幕和动作仍然是 Premiere 自己的文字和关键帧，之后你可以亲手修改。</p>

<p align="center"><a href="https://github.com/pzxe/vibe-editor/releases"><b>下载 Windows 版</b></a> · 版本 0.3.0 · 免费 · Apache-2.0</p>

[English](../../README.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [فارسی](README.fa.md) · [Français](README.fr.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Nederlands](README.nl.md) · [Polski](README.pl.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [ไทย](README.th.md) · [Türkçe](README.tr.md) · [اردو](README.ur.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-Hans.md) · [繁體中文](README.zh-Hant.md)

![Vibe Editor](../../assets/demo/edit.gif)

> **早期版本，请先阅读。** 在 Premiere Pro 26.5.1 中，剪切、动作、交叉溶解、文字、图片、音乐和导出都已成功运行。其余的很多功能只在模拟的 Premiere 上测试过。请在项目副本上操作，有问题请[告诉我们](https://github.com/pzxe/vibe-editor/issues)。本页的录像是在 Premiere 里用开发版录制的，其中 Claude 通过 Claude Code 回答。下载版的聊天使用你自己的 API 密钥。

## 为什么选择 Vibe Editor

剪掉静音、把语音变成字幕、清理声音，这些常常按月收费。在这里是免费的。

- **免费。** 不用订阅，没有试用期，没有水印，也不需要我们的账号。
- **可以再改。** 标题和字幕是 Premiere 文字，动作是普通关键帧。点一下就能编辑。
- **在你的电脑上运行。** 语音识别、停顿剪切、声音清理和图形制作都在你自己的电脑上完成。
- **可撤销。** 每次改动都会保存一个还原点，一键即可撤回整项操作。
- **22 种语言。** 包括从右向左书写的语言。
- **开放。** 所有代码都在这里，任何人都可以阅读、检查和改进。

## 能做什么

| 工具 | 功能 |
|---|---|
| 聊天 | “剪掉前十秒”“慢慢放大这个片段”“把这个移到第二条轨道” |
| 文字和标题 | 真正的 Premiere 文字，带字体、颜色、位置和动作 |
| 剪掉停顿 | 找出无声的停顿，剪掉并合拢空隙 |
| 根据语音生成字幕 | 你来选择由谁来听写，以及字幕的样式。可用于所选片段或整条时间线 |
| 保存字幕 | 保存 SRT 文件，可直接用于 YouTube |
| 清理声音 | 降低背景噪音，让音量均衡。原始音频会保留，但处于关闭状态 |
| 缩放和淡化 | 快速推近、缓慢缩放、淡入淡出 |
| 标记节拍 | 在每个节拍或突然出现的声音处打上标记 |
| 日常编辑 | 在播放头处剪开、删除、关闭和开启、标记、轨道、复制序列、撤销 |
| 动态图形 | 标题、下三分之一字幕条、计数器、霓虹灯牌、3D 形状等，背景透明 |
| 效果和转场 | 添加、修改设置、制作动画 |
| YouTube 章节 | 读取说话内容，写出章节列表 |
| 精彩片段 | 从长录像中找出最精彩的时刻 |
| 图片、声音、视频 | 搜索开放授权的文件，并告诉你需要署名的版权信息 |
| 文件 | 制作和读取 Word、Excel、PDF、ZIP、图片、视频和声音文件 |
| 项目 | 素材箱、序列、导入、字幕轨道、导出 |
| 插件 | 55 个由其他作者制作的免费插件和素材包，在面板内的列表中安装 |

## 界面是什么样的

[![Voyager](../../assets/demo/documentary.gif)](https://pzxe.github.io/vibe-editor/)

这部短片是在聊天中做出来的：脚本、图片、音乐、标题和转场，之后又用几条简短的消息做了修改。点击图片观看有声视频。 [来源](../../assets/demo/CREDITS.md)

![聊天, 插件, 设置, 关于, Claude](../../assets/demo/tour.gif)

| 聊天 | 插件 |
|---|---|
| ![聊天](../../assets/screenshots/chat.png) | ![插件](../../assets/screenshots/plugins.png) |

| 设置 | 关于 |
|---|---|
| ![设置](../../assets/screenshots/settings.png) | ![关于](../../assets/screenshots/about.png) |

## 安装

你需要 Windows 10 或 11（64 位）、Premiere Pro 26.3 或更高版本，以及用于字幕和图形的 Chrome 或 Edge。

1. 打开 [Releases 页面](https://github.com/pzxe/vibe-editor/releases)，下载以 `setup.exe` 结尾的文件。
2. 打开它。如果 Windows 弹出警告，请点击 **更多信息**，再点击 **仍要运行**。安装程序目前还没有签名，因为签名证书需要付费。
3. 保持勾选 Premiere 面板，完成安装。
4. 启动 Premiere，打开项目副本，然后选择 **Window > Extensions > Vibe Editor**。
5. 如要使用字幕：在面板中打开 **设置**，下载一次语音识别（591 MB）。那里还有一个更慢但更准确的模型（3.1 GB）。

如需卸载，请使用 Windows 的 设置 > 应用。

## 连接 Claude

一切都在聊天中提出，而聊天需要以下两者之一：

- **你自己的 Anthropic API 密钥。** 点击面板顶部的 Claude 按钮，粘贴密钥。费用由 Anthropic 按你的用量向你收取。密钥会加密保存在你的电脑上。
- **你自己的 Claude Code。** 在安装程序中勾选 Claude Code 的选项。然后在 Premiere 和 Vibe Editor 面板都已打开的情况下，让 Claude Code 帮你编辑时间线。

使用 Claude 时，你的消息，以及它需要的图片、文字和时间线信息会发送给 Anthropic。

## 目前还做不到的事

- 只能在 Windows 上运行，而且只能配合 Premiere Pro 使用。
- 大部分功能还没有在真实的 Premiere 中测试过。
- 无法启动 Premiere 自带的语音转文字。你需要先在 Premiere 中转写，保存为 SRT 文件，再把它附上。
- 逐词跟随的字幕每个词用一个文字剪辑，所以长视频会有非常多的剪辑。
- 文字中单独一个词换颜色，目前在 Premiere 里还显示不出来。
- 不会自动去掉“嗯”“呃”这类语气词。
- 不支持移动的蒙版、色轮和嵌套序列。
- Claude 看到的只是视频的静态画面和声音的图像，它不会观看视频，也听不到声音。
- 有些操作用到了 Adobe 没有公开说明的 Premiere 功能，所以 Premiere 更新后可能失效。你可以在设置中关闭这项功能。
- 各语言的翻译由 AI 完成，尚未经过母语者校对。

## 其他作者的插件

插件页面指向以下各位的作品。感谢：

[@fayewave](https://github.com/fayewave) · [@eusouored](https://github.com/eusouored) · [@kimichenn](https://github.com/kimichenn) · [@wabimochi](https://github.com/wabimochi) · [@Kuredew](https://github.com/Kuredew) · [@tmoroney](https://github.com/tmoroney) · [@SysAdminDoc](https://github.com/SysAdminDoc) · [@Bulka0a](https://github.com/Bulka0a) · [@theakilvijay](https://github.com/theakilvijay) · [@hughminhphan](https://github.com/hughminhphan) · [@gyroflow](https://github.com/gyroflow) · [@ntsc-rs](https://github.com/ntsc-rs) · [@lukaszomasta](https://github.com/lukaszomasta) · [@Kemerd](https://github.com/Kemerd) · [@werman](https://github.com/werman) · [@lucianodato](https://github.com/lucianodato) · [@ZL-Audio](https://github.com/ZL-Audio) · [@michaelwillis](https://github.com/michaelwillis) · [@surge-synthesizer](https://github.com/surge-synthesizer) · [@jerryuhoo](https://github.com/jerryuhoo) · [@mzuther](https://github.com/mzuther) · [@igorski](https://github.com/igorski) · [@Alex25820](https://github.com/Alex25820) · [@luciansofronie](https://github.com/luciansofronie) · [@eryukselaskar](https://github.com/eryukselaskar)

[附许可证的完整列表](../PLUGIN_CREDITS.md)

## 一起来开发

Vibe Editor 免费，代码开放，还有很多地方可以改进。无论你写代码还是只做剪辑，都欢迎参与。试用后[告诉我们哪里出了问题](https://github.com/pzxe/vibe-editor/issues)，写下一个想法，修正翻译，或者修改代码。你也可以复制这个项目，做成自己的工具。[如何参与](../../CONTRIBUTING.md)

## 帮助与建议

在面板中打开 **关于**，即可报告问题或提出建议，也可以在 [Issues 页面](https://github.com/pzxe/vibe-editor/issues)留言。如果 Vibe Editor 对你有帮助，点个星标能让更多人找到它。

[用户指南](../USER_GUIDE.md) · [问题与解答](../TROUBLESHOOTING.md) · [更新记录](../../CHANGELOG.md) · [开发者文档](../DEVELOPMENT.md) · [安全](../../SECURITY.md) · [参与贡献](../../CONTRIBUTING.md)

## 许可证

[Apache License 2.0](../../LICENSE)。Vibe Editor 是一个独立项目，并非由 Adobe 或 Anthropic 制作、认可或提供支持。Premiere Pro 是 Adobe 的商标，Claude 是 Anthropic 的商标。你需要自备正版授权的 Premiere Pro。
