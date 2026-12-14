<p align="center"><img src="../../assets/brand/banner.png" alt="Vibe coding? Nahhhh. Vibe editing." width="100%"></p>

<h1 align="center">Vibe Editor</h1>

<p align="center"><b>Vibe coding? Nahhhh. Vibe editing.</b><br><b>Um assistente de IA gratuito e de código aberto dentro do Adobe Premiere Pro.</b><br>Escreva no chat o que você quer e ele edita a sua timeline. Títulos, legendas e movimento continuam sendo texto e quadros-chave do próprio Premiere, então depois você pode mudá-los à mão.</p>

<p align="center"><a href="https://github.com/pzxe/vibe-editor/releases"><b>Baixar para Windows</b></a> · Versão 0.3.0 · Grátis · Apache-2.0</p>

[English](../../README.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [فارسی](README.fa.md) · [Français](README.fr.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Nederlands](README.nl.md) · [Polski](README.pl.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [ไทย](README.th.md) · [Türkçe](README.tr.md) · [اردو](README.ur.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-Hans.md) · [繁體中文](README.zh-Hant.md)

![Vibe Editor](../../assets/demo/edit.gif)

> **Versão inicial. Leia isto primeiro.** No Premiere Pro 26.5.1 funcionaram os cortes, o movimento, as dissoluções, o texto, as imagens, a música e a exportação. Boa parte do resto só foi testada em um Premiere simulado. Trabalhe em uma cópia do projeto e [conte para nós](https://github.com/pzxe/vibe-editor/issues) o que der errado. As gravações desta página foram feitas dentro do Premiere com uma versão de desenvolvimento em que o Claude responde pelo Claude Code. Na versão para baixar, o chat usa a sua própria chave de API.

## Por que o Vibe Editor

Cortar silêncios, transformar fala em legendas e limpar o som costuma ser vendido como assinatura mensal. Aqui é grátis.

- **Grátis.** Sem assinatura, sem período de teste, sem marca d'água, sem conta conosco.
- **Dá para mudar.** Títulos e legendas são texto do Premiere e o movimento são quadros-chave comuns. Clique em qualquer coisa e edite.
- **No seu computador.** O reconhecimento de fala, o corte de pausas, a limpeza de som e os gráficos rodam no seu próprio computador.
- **Desfazer.** Cada alteração salva um ponto de restauração. Um toque desfaz o trabalho inteiro.
- **22 idiomas.** Inclusive os que se escrevem da direita para a esquerda.
- **Aberto.** Todo o código está aqui. Qualquer pessoa pode ler, conferir e melhorar.

## O que ele faz

| Ferramenta | O que faz |
|---|---|
| Chat | "Corte os primeiros dez segundos", "dê um zoom lento neste clipe", "mova isto para a segunda trilha" |
| Texto e títulos | Texto real do Premiere com fonte, cor, posição e movimento |
| Cortar pausas | Encontra as pausas em silêncio, corta e fecha os espaços |
| Legendas a partir da fala | Você escolhe quem escuta e como as legendas aparecem. Elas cobrem o clipe selecionado ou a linha do tempo inteira |
| Arquivos de legenda | Salva arquivos SRT, prontos para o YouTube |
| Limpar o som | Menos ruído de fundo e volume uniforme. O original é mantido, desligado |
| Zooms e fades | Zooms rápidos de impacto, zooms lentos, fades |
| Marcar as batidas | Coloca um marcador em cada batida ou som repentino |
| Edições do dia a dia | Cortar no cursor, remover, desligar e ligar, marcadores, trilhas, copiar a sequência, desfazer |
| Gráficos animados | Títulos, terços inferiores, contadores, letreiros de néon, formas 3D e mais, com fundo transparente |
| Efeitos e transições | Adiciona, muda as configurações, anima |
| Capítulos do YouTube | Lê o que é dito e escreve a lista de capítulos |
| Destaques | Encontra os melhores momentos de uma gravação longa |
| Imagens, sons, vídeo | Procura arquivos com licença aberta e diz quais créditos você deve dar |
| Arquivos | Cria e lê Word, Excel, PDF, ZIP, imagens, vídeo e som |
| Projeto | Pastas, sequências, importações, trilhas de legenda, exportação |
| Plugins | 55 plugins e pacotes gratuitos de outros criadores, instalados de uma lista dentro do painel |

## Como fica

[![Voyager](../../assets/demo/documentary.gif)](https://pzxe.github.io/vibe-editor/)

Este curta foi feito pelo chat: roteiro, imagens, música, títulos e transições, e depois algumas mensagens curtas de correção. Clique na imagem para ver o vídeo com som. [Fontes](../../assets/demo/CREDITS.md)

![Chat, Plugins, Configurações, Sobre, Claude](../../assets/demo/tour.gif)

| Chat | Plugins |
|---|---|
| ![Chat](../../assets/screenshots/chat.png) | ![Plugins](../../assets/screenshots/plugins.png) |

| Configurações | Sobre |
|---|---|
| ![Configurações](../../assets/screenshots/settings.png) | ![Sobre](../../assets/screenshots/about.png) |

## Instalação

Você precisa do Windows 10 ou 11 (64 bits), do Premiere Pro 26.3 ou mais novo, e do Chrome ou Edge para legendas e gráficos.

1. Abra a [página de Releases](https://github.com/pzxe/vibe-editor/releases) e baixe o arquivo que termina em `setup.exe`.
2. Abra-o. Se o Windows mostrar um aviso, clique em **Mais informações** e depois em **Executar assim mesmo**. O instalador ainda não é assinado, porque um certificado de assinatura custa dinheiro.
3. Deixe o painel do Premiere marcado e conclua.
4. Abra o Premiere, abra uma cópia do seu projeto e escolha **Window > Extensions > Vibe Editor**.
5. Para as legendas: abra **Configurações** no painel e baixe o reconhecimento de fala uma vez (591 MB). Há também um modelo mais lento e mais preciso (3,1 GB).

Para remover, use Configurações do Windows > Aplicativos.

## Conectar o Claude

Tudo é pedido no chat, e o chat precisa de uma destas duas coisas:

- **Sua própria chave de API da Anthropic.** Clique no botão Claude no topo do painel e cole a chave. A Anthropic cobra de você pelo que usar. A chave fica guardada criptografada no seu computador.
- **Seu próprio Claude Code.** Marque a caixa do Claude Code no instalador. Depois peça ao Claude Code para editar sua linha do tempo enquanto o Premiere e o painel do Vibe Editor estiverem abertos.

Com o Claude, suas mensagens e as imagens, os textos e os detalhes da linha do tempo de que ele precisa são enviados à Anthropic.

## O que ele ainda não faz

- Roda só no Windows, e só com o Premiere Pro.
- A maior parte dele ainda não foi testada em um Premiere real.
- Ele não consegue iniciar a transcrição do próprio Premiere. Você transcreve no Premiere, salva o arquivo SRT e o anexa.
- Legendas que seguem cada palavra usam um clipe de texto por palavra, então um vídeo longo fica com muitos clipes.
- Uma única palavra de outra cor dentro de um texto ainda não aparece no Premiere.
- Ele não remove sozinho palavras de preenchimento, como "hum" e "é...".
- Sem máscaras em movimento, rodas de cor ou sequências aninhadas.
- O Claude vê imagens estáticas do seu vídeo e uma imagem do som. Ele não assiste nem ouve.
- Algumas ações usam uma parte do Premiere que a Adobe não documenta, então uma atualização do Premiere pode quebrá-las. Você pode desligar isso em Configurações.
- As traduções foram feitas por IA e não foram revisadas por falantes nativos.

## Plugins de outros criadores

A página de plugins leva ao trabalho destas pessoas. Obrigado a:

[@fayewave](https://github.com/fayewave) · [@eusouored](https://github.com/eusouored) · [@kimichenn](https://github.com/kimichenn) · [@wabimochi](https://github.com/wabimochi) · [@Kuredew](https://github.com/Kuredew) · [@tmoroney](https://github.com/tmoroney) · [@SysAdminDoc](https://github.com/SysAdminDoc) · [@Bulka0a](https://github.com/Bulka0a) · [@theakilvijay](https://github.com/theakilvijay) · [@hughminhphan](https://github.com/hughminhphan) · [@gyroflow](https://github.com/gyroflow) · [@ntsc-rs](https://github.com/ntsc-rs) · [@lukaszomasta](https://github.com/lukaszomasta) · [@Kemerd](https://github.com/Kemerd) · [@werman](https://github.com/werman) · [@lucianodato](https://github.com/lucianodato) · [@ZL-Audio](https://github.com/ZL-Audio) · [@michaelwillis](https://github.com/michaelwillis) · [@surge-synthesizer](https://github.com/surge-synthesizer) · [@jerryuhoo](https://github.com/jerryuhoo) · [@mzuther](https://github.com/mzuther) · [@igorski](https://github.com/igorski) · [@Alex25820](https://github.com/Alex25820) · [@luciansofronie](https://github.com/luciansofronie) · [@eryukselaskar](https://github.com/eryukselaskar)

[A lista completa, com licenças](../PLUGIN_CREDITS.md)

## Venha construir com a gente

O Vibe Editor é gratuito, o código é aberto e ainda há muito o que melhorar. Todo mundo é bem-vindo, quem programa e quem só edita. Experimente e [conte o que deu errado](https://github.com/pzxe/vibe-editor/issues), escreva uma ideia, corrija uma tradução ou mude o código. Você também pode copiar o projeto e criar algo seu. [Como contribuir](../../CONTRIBUTING.md)

## Ajuda e ideias

Abra **Sobre** no painel para relatar um problema ou enviar uma ideia, ou escreva na [página de Issues](https://github.com/pzxe/vibe-editor/issues). Se o Vibe Editor ajuda você, uma estrela ajuda outras pessoas a encontrá-lo.

[Guia do usuário](../USER_GUIDE.md) · [Problemas e respostas](../TROUBLESHOOTING.md) · [O que mudou](../../CHANGELOG.md) · [Para desenvolvedores](../DEVELOPMENT.md) · [Segurança](../../SECURITY.md) · [Como contribuir](../../CONTRIBUTING.md)

## Licença

[Apache License 2.0](../../LICENSE). O Vibe Editor é um projeto independente. Não é feito, endossado nem suportado pela Adobe ou pela Anthropic. Premiere Pro é marca registrada da Adobe, e Claude é marca registrada da Anthropic. Você precisa ter o seu próprio Premiere Pro licenciado.
