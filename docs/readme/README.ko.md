<p align="center"><img src="../../assets/brand/banner.png" alt="Vibe coding? Nahhhh. Vibe editing." width="100%"></p>

<h1 align="center">Vibe Editor</h1>

<p align="center"><b>Vibe coding? Nahhhh. Vibe editing.</b><br><b>Adobe Premiere Pro 안에서 쓰는 무료 오픈 소스 AI 어시스턴트.</b><br>채팅에 원하는 것을 쓰면 타임라인을 편집합니다. 제목, 자막, 움직임은 Premiere 자체의 텍스트와 키프레임으로 남으므로 나중에 직접 바꿀 수 있습니다.</p>

<p align="center"><a href="https://github.com/pzxe/vibe-editor/releases"><b>Windows용 다운로드</b></a> · 버전 0.3.0 · 무료 · Apache-2.0</p>

[English](../../README.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [فارسی](README.fa.md) · [Français](README.fr.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Nederlands](README.nl.md) · [Polski](README.pl.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [ไทย](README.th.md) · [Türkçe](README.tr.md) · [اردو](README.ur.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-Hans.md) · [繁體中文](README.zh-Hant.md)

![Vibe Editor](../../assets/demo/edit.gif)

> **초기 버전입니다. 먼저 읽어 주세요.** Premiere Pro 26.5.1에서 자르기, 움직임, 크로스 디졸브, 텍스트, 이미지, 음악, 내보내기가 작동했습니다. 나머지 상당 부분은 모의 Premiere에서만 시험했습니다. 프로젝트 사본으로 작업하고 문제가 있으면 [알려 주세요](https://github.com/pzxe/vibe-editor/issues). 이 페이지의 녹화는 Claude가 Claude Code를 통해 답하는 개발 버전으로 Premiere 안에서 찍었습니다. 내려받는 버전의 채팅은 본인의 API 키를 사용합니다.

## Vibe Editor를 쓰는 이유

무음 자르기, 말을 자막으로 바꾸기, 소리 정리는 월 구독으로 팔리는 경우가 많습니다. 여기서는 무료입니다.

- **무료.** 구독도, 체험판도, 워터마크도, 저희 쪽 계정도 필요 없습니다.
- **직접 수정 가능.** 제목과 자막은 Premiere 텍스트이고 움직임은 일반 키프레임입니다. 클릭해서 편집하세요.
- **내 컴퓨터에서 처리.** 음성 인식, 멈춤 구간 자르기, 소리 정리, 그래픽 제작이 모두 내 컴퓨터에서 실행됩니다.
- **되돌리기.** 변경할 때마다 복원 지점을 저장합니다. 버튼 한 번으로 작업 전체를 되돌립니다.
- **22개 언어.** 오른쪽에서 왼쪽으로 쓰는 언어도 포함합니다.
- **오픈.** 코드가 모두 공개되어 있습니다. 누구나 읽고, 확인하고, 개선할 수 있습니다.

## 할 수 있는 일

| 도구 | 하는 일 |
|---|---|
| 채팅 | "처음 10초를 잘라 줘", "이 클립을 천천히 확대해 줘", "이걸 두 번째 트랙으로 옮겨 줘" |
| 텍스트와 제목 | 글꼴, 색, 위치, 움직임이 있는 실제 Premiere 텍스트 |
| 멈춤 구간 잘라내기 | 소리가 없는 멈춤 구간을 찾아 잘라내고 빈틈을 메웁니다 |
| 음성으로 자막 만들기 | 음성을 들을 대상과 자막 모양을 고릅니다. 선택한 클립이나 타임라인 전체에 적용됩니다 |
| 자막 저장 | YouTube에 바로 쓸 수 있는 SRT 파일로 저장합니다 |
| 소리 정리 | 배경 소음을 줄이고 음량을 고르게 맞춥니다. 원본은 꺼진 상태로 남겨 둡니다 |
| 줌 및 페이드 | 펀치인 줌, 느린 줌, 페이드 |
| 비트에 표시 | 비트나 갑작스러운 소리마다 마커를 찍습니다 |
| 자주 쓰는 편집 | 재생 헤드에서 자르기, 삭제, 끄기와 켜기, 마커, 트랙, 시퀀스 복사, 실행 취소 |
| 애니메이션 그래픽 | 제목, 하단 자막, 카운터, 네온사인, 3D 도형 등을 투명 배경으로 만듭니다 |
| 효과와 전환 | 추가하고, 설정을 바꾸고, 애니메이션을 줍니다 |
| YouTube 챕터 | 말한 내용을 읽고 챕터 목록을 작성합니다 |
| 하이라이트 | 긴 녹화본에서 가장 좋은 장면을 찾습니다 |
| 이미지, 소리, 영상 | 공개 라이선스 파일을 검색하고, 표기해야 할 저작자 정보를 알려 줍니다 |
| 파일 | Word, Excel, PDF, ZIP, 이미지, 영상, 소리를 만들고 읽습니다 |
| 프로젝트 | 빈, 시퀀스, 가져오기, 자막 트랙, 내보내기 |
| 플러그인 | 다른 제작자들의 무료 플러그인과 팩 55개를 패널 안의 목록에서 설치 |

## 이런 모습입니다

[![Voyager](../../assets/demo/documentary.gif)](https://pzxe.github.io/vibe-editor/)

이 짧은 영상은 채팅으로 만들었습니다. 대본, 이미지, 음악, 제목, 전환을 만든 뒤 짧은 메시지로 몇 번 고쳤습니다. 그림을 클릭하면 소리가 있는 영상을 볼 수 있습니다. [출처](../../assets/demo/CREDITS.md)

![채팅, 플러그인, 설정, 정보, Claude](../../assets/demo/tour.gif)

| 채팅 | 플러그인 |
|---|---|
| ![채팅](../../assets/screenshots/chat.png) | ![플러그인](../../assets/screenshots/plugins.png) |

| 설정 | 정보 |
|---|---|
| ![설정](../../assets/screenshots/settings.png) | ![정보](../../assets/screenshots/about.png) |

## 설치

Windows 10 또는 11(64비트), Premiere Pro 26.3 이상, 그리고 자막과 그래픽을 위한 Chrome 또는 Edge가 필요합니다.

1. [Releases 페이지](https://github.com/pzxe/vibe-editor/releases)를 열고 `setup.exe`로 끝나는 파일을 내려받습니다.
2. 파일을 엽니다. Windows에 경고가 나타나면 **추가 정보**를 누른 다음 **실행**을 누릅니다. 서명 인증서에 비용이 들기 때문에 설치 프로그램은 아직 서명되어 있지 않습니다.
3. Premiere 패널 항목을 선택한 상태로 두고 설치를 마칩니다.
4. Premiere를 실행하고 프로젝트 사본을 연 다음 **Window > Extensions > Vibe Editor**를 선택합니다.
5. 자막을 쓰려면 패널의 **설정**을 열어 음성 인식을 한 번 내려받습니다(591 MB). 더 느리지만 더 정확한 모델도 있습니다(3.1 GB).

삭제하려면 Windows 설정 > 앱을 이용하세요.

## Claude 연결하기

모든 것은 채팅에서 요청하며, 채팅에는 다음 둘 중 하나가 필요합니다.

- **본인의 Anthropic API 키.** 패널 상단의 Claude 버튼을 누르고 키를 붙여 넣습니다. 사용한 만큼 Anthropic에서 요금을 청구합니다. 키는 암호화되어 내 컴퓨터에 저장됩니다.
- **본인의 Claude Code.** 설치 프로그램에서 Claude Code 확인란을 선택합니다. 그런 다음 Premiere와 Vibe Editor 패널을 열어 둔 상태에서 Claude Code에게 타임라인 편집을 요청합니다.

Claude를 쓰면 내 메시지와, Claude에 필요한 이미지, 텍스트, 타임라인 정보가 Anthropic으로 전송됩니다.

## 아직 할 수 없는 일

- Windows에서만, 그리고 Premiere Pro와 함께만 실행됩니다.
- 대부분의 기능은 아직 실제 Premiere에서 테스트하지 않았습니다.
- Premiere 자체의 음성 변환(문자 변환)을 시작할 수 없습니다. Premiere에서 변환하고 SRT 파일로 저장한 뒤 첨부해야 합니다.
- 단어마다 따라가는 자막은 단어 하나에 텍스트 클립 하나를 쓰므로 긴 영상에서는 클립이 아주 많아집니다.
- 텍스트 안에서 한 단어만 다른 색으로 하는 것은 아직 Premiere에 표시되지 않습니다.
- "음", "어" 같은 군더더기 말은 알아서 지우지 않습니다.
- 움직이는 마스크, 컬러 휠, 중첩 시퀀스는 지원하지 않습니다.
- Claude는 영상의 정지 화면과 소리를 그린 이미지만 봅니다. 영상을 보거나 소리를 듣지는 않습니다.
- 일부 동작은 Adobe가 문서화하지 않은 Premiere의 기능을 사용하므로, Premiere 업데이트로 작동하지 않을 수 있습니다. 설정에서 이 기능을 끌 수 있습니다.
- 번역은 AI가 만들었으며, 원어민이 검토하지 않았습니다.

## 다른 제작자들의 플러그인

플러그인 페이지는 다음 분들의 작업으로 연결됩니다. 감사합니다.

[@fayewave](https://github.com/fayewave) · [@eusouored](https://github.com/eusouored) · [@kimichenn](https://github.com/kimichenn) · [@wabimochi](https://github.com/wabimochi) · [@Kuredew](https://github.com/Kuredew) · [@tmoroney](https://github.com/tmoroney) · [@SysAdminDoc](https://github.com/SysAdminDoc) · [@Bulka0a](https://github.com/Bulka0a) · [@theakilvijay](https://github.com/theakilvijay) · [@hughminhphan](https://github.com/hughminhphan) · [@gyroflow](https://github.com/gyroflow) · [@ntsc-rs](https://github.com/ntsc-rs) · [@lukaszomasta](https://github.com/lukaszomasta) · [@Kemerd](https://github.com/Kemerd) · [@werman](https://github.com/werman) · [@lucianodato](https://github.com/lucianodato) · [@ZL-Audio](https://github.com/ZL-Audio) · [@michaelwillis](https://github.com/michaelwillis) · [@surge-synthesizer](https://github.com/surge-synthesizer) · [@jerryuhoo](https://github.com/jerryuhoo) · [@mzuther](https://github.com/mzuther) · [@igorski](https://github.com/igorski) · [@Alex25820](https://github.com/Alex25820) · [@luciansofronie](https://github.com/luciansofronie) · [@eryukselaskar](https://github.com/eryukselaskar)

[라이선스가 포함된 전체 목록](../PLUGIN_CREDITS.md)

## 함께 만들어요

Vibe Editor는 무료이고 코드가 공개되어 있으며, 개선할 것이 아직 많습니다. 코드를 쓰는 분도, 편집만 하는 분도 모두 환영합니다. 써 보고 [무엇이 안 됐는지 알려 주세요](https://github.com/pzxe/vibe-editor/issues). 아이디어를 적거나 번역을 고치거나 코드를 바꿔도 좋습니다. 프로젝트를 복사해 자신만의 도구를 만들어도 됩니다. [참여 방법](../../CONTRIBUTING.md)

## 도움말과 의견

패널의 **정보**를 열어 문제를 신고하거나 의견을 보내거나, [Issues 페이지](https://github.com/pzxe/vibe-editor/issues)에 글을 남겨 주세요. Vibe Editor가 도움이 되었다면 별을 눌러 주시면 다른 사람이 찾는 데 도움이 됩니다.

[사용자 가이드](../USER_GUIDE.md) · [문제와 해결](../TROUBLESHOOTING.md) · [변경 내역](../../CHANGELOG.md) · [개발자용](../DEVELOPMENT.md) · [보안](../../SECURITY.md) · [기여하기](../../CONTRIBUTING.md)

## 라이선스

[Apache License 2.0](../../LICENSE). Vibe Editor는 독립 프로젝트입니다. Adobe나 Anthropic이 만들거나 보증하거나 지원하는 것이 아닙니다. Premiere Pro는 Adobe의 상표이고, Claude는 Anthropic의 상표입니다. 정식 라이선스를 받은 Premiere Pro는 직접 마련해야 합니다.
