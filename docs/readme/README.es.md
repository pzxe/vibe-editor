<p align="center"><img src="../../assets/brand/banner.png" alt="Vibe coding? Nahhhh. Vibe editing." width="100%"></p>

<h1 align="center">Vibe Editor</h1>

<p align="center"><b>Vibe coding? Nahhhh. Vibe editing.</b><br><b>Un asistente de IA gratuito y de código abierto dentro de Adobe Premiere Pro.</b><br>Escribe en el chat lo que quieres y edita tu línea de tiempo. Los títulos, los subtítulos y el movimiento siguen siendo texto y fotogramas clave de Premiere, así que después puedes cambiarlos a mano.</p>

<p align="center"><a href="https://github.com/pzxe/vibe-editor/releases"><b>Descargar para Windows</b></a> · Versión 0.3.0 · Gratis · Apache-2.0</p>

[English](../../README.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [فارسی](README.fa.md) · [Français](README.fr.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Nederlands](README.nl.md) · [Polski](README.pl.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [ไทย](README.th.md) · [Türkçe](README.tr.md) · [اردو](README.ur.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-Hans.md) · [繁體中文](README.zh-Hant.md)

![Vibe Editor](../../assets/demo/edit.gif)

> **Versión temprana. Lee esto primero.** En Premiere Pro 26.5.1 funcionaron los cortes, el movimiento, los fundidos, el texto, las imágenes, la música y la exportación. Buena parte del resto solo se ha probado en un Premiere simulado. Trabaja con una copia de tu proyecto y [cuéntanos](https://github.com/pzxe/vibe-editor/issues) qué falla. Las grabaciones de esta página se hicieron dentro de Premiere con una versión de desarrollo en la que Claude responde a través de Claude Code. En la descarga, el chat usa tu propia clave de API.

## Por qué Vibe Editor

Quitar silencios, convertir la voz en subtítulos y limpiar el sonido suele venderse como suscripción mensual. Aquí es gratis.

- **Gratis.** Sin suscripción, sin prueba, sin marca de agua, sin cuenta con nosotros.
- **Se puede cambiar.** Los títulos y subtítulos son texto de Premiere y el movimiento son fotogramas clave normales. Haz clic en cualquier cosa y edítala.
- **En tu ordenador.** El reconocimiento de voz, el corte de pausas, la limpieza del sonido y los gráficos se ejecutan en tu propio ordenador.
- **Deshacer.** Cada cambio guarda un punto de restauración. Una pulsación deshace todo el trabajo.
- **22 idiomas.** Incluidos los que se escriben de derecha a izquierda.
- **Abierto.** Todo el código está aquí. Cualquiera puede leerlo, revisarlo y mejorarlo.

## Qué puede hacer

| Herramienta | Qué hace |
|---|---|
| Chat | «Corta los primeros diez segundos», «haz un zoom lento en este clip», «mueve esto a la segunda pista» |
| Texto y títulos | Texto real de Premiere con fuente, color, posición y movimiento |
| Cortar pausas | Encuentra las pausas en silencio, las corta y cierra los huecos |
| Subtítulos a partir de la voz | Tú eliges quién escucha y cómo se ven los subtítulos. Cubren el clip seleccionado o toda la línea de tiempo |
| Archivos de subtítulos | Guarda archivos SRT, listos para YouTube |
| Limpiar el sonido | Menos ruido de fondo y un volumen uniforme. El original se conserva, desactivado |
| Zooms y fundidos | Zooms de impacto, zooms lentos, fundidos |
| Marcar los beats | Pone un marcador en cada beat o sonido repentino |
| Ediciones del día a día | Cortar en el cabezal de reproducción, eliminar, desactivar y activar, marcadores, pistas, copiar la secuencia, deshacer |
| Gráficos animados | Títulos, rótulos inferiores, contadores, letreros de neón, formas 3D y más, con fondo transparente |
| Efectos y transiciones | Los añade, cambia sus ajustes y los anima |
| Capítulos de YouTube | Lee lo que se dice y escribe la lista de capítulos |
| Momentos destacados | Encuentra los mejores momentos de una grabación larga |
| Imágenes, sonidos, vídeo | Busca archivos con licencia abierta y te dice qué créditos debes dar |
| Archivos | Crea y lee Word, Excel, PDF, ZIP, imágenes, vídeo y sonido |
| Proyecto | Carpetas, secuencias, importaciones, pistas de subtítulos, exportación |
| Plugins | 55 plugins y paquetes gratuitos de otros creadores, que se instalan desde una lista dentro del panel |

## Así se ve

[![Voyager](../../assets/demo/documentary.gif)](https://pzxe.github.io/vibe-editor/)

Este corto se hizo desde el chat: guion, imágenes, música, títulos y transiciones, y después unos mensajes breves para corregirlo. Haz clic en la imagen para ver el vídeo con sonido. [Fuentes](../../assets/demo/CREDITS.md)

![Chat, Plugins, Ajustes, Acerca de, Claude](../../assets/demo/tour.gif)

| Chat | Plugins |
|---|---|
| ![Chat](../../assets/screenshots/chat.png) | ![Plugins](../../assets/screenshots/plugins.png) |

| Ajustes | Acerca de |
|---|---|
| ![Ajustes](../../assets/screenshots/settings.png) | ![Acerca de](../../assets/screenshots/about.png) |

## Instalación

Necesitas Windows 10 u 11 (64 bits), Premiere Pro 26.3 o posterior, y Chrome o Edge para los subtítulos y los gráficos.

1. Abre la [página de Releases](https://github.com/pzxe/vibe-editor/releases) y descarga el archivo que termina en `setup.exe`.
2. Ábrelo. Si Windows muestra una advertencia, pulsa **Más información** y luego **Ejecutar de todas formas**. El instalador aún no está firmado, porque un certificado de firma cuesta dinero.
3. Deja marcado el panel de Premiere y termina.
4. Inicia Premiere, abre una copia de tu proyecto y elige **Window > Extensions > Vibe Editor**.
5. Para los subtítulos: abre **Ajustes** en el panel y descarga el reconocimiento de voz una vez (591 MB). Allí también hay un modelo más lento y más preciso (3,1 GB).

Para quitarlo, usa Configuración de Windows > Aplicaciones.

## Conectar Claude

Todo se pide en el chat, y el chat necesita una de estas dos cosas:

- **Tu propia clave de API de Anthropic.** Pulsa el botón de Claude en la parte superior del panel y pega la clave. Anthropic te cobra lo que uses. La clave se guarda cifrada en tu ordenador.
- **Tu propio Claude Code.** Marca la casilla de Claude Code en el instalador. Después pídele a Claude Code que edite tu línea de tiempo mientras Premiere y el panel de Vibe Editor están abiertos.

Con Claude, tus mensajes y las imágenes, el texto y los detalles de la línea de tiempo que necesita se envían a Anthropic.

## Lo que todavía no puede hacer

- Solo funciona en Windows y solo con Premiere Pro.
- La mayor parte todavía no se ha probado en un Premiere real.
- No puede iniciar la transcripción propia de Premiere. Transcribes en Premiere, guardas el archivo SRT y lo adjuntas.
- Los subtítulos que siguen cada palabra usan un clip de texto por palabra, así que un vídeo largo acaba con muchos clips.
- Una sola palabra de otro color dentro de un texto todavía no se ve en Premiere.
- No elimina por sí solo muletillas como «eh» o «mmm».
- Sin máscaras en movimiento, ruedas de color ni secuencias anidadas.
- Claude ve imágenes fijas de tu vídeo y una imagen del sonido. No lo mira ni lo escucha.
- Algunas acciones usan una parte de Premiere que Adobe no documenta, así que una actualización de Premiere puede romperlas. Puedes desactivarlo en Ajustes.
- Las traducciones las ha hecho una IA y no las han revisado hablantes nativos.

## Plugins de otros creadores

La página de plugins lleva al trabajo de estas personas. Gracias:

[@fayewave](https://github.com/fayewave) · [@eusouored](https://github.com/eusouored) · [@kimichenn](https://github.com/kimichenn) · [@wabimochi](https://github.com/wabimochi) · [@Kuredew](https://github.com/Kuredew) · [@tmoroney](https://github.com/tmoroney) · [@SysAdminDoc](https://github.com/SysAdminDoc) · [@Bulka0a](https://github.com/Bulka0a) · [@theakilvijay](https://github.com/theakilvijay) · [@hughminhphan](https://github.com/hughminhphan) · [@gyroflow](https://github.com/gyroflow) · [@ntsc-rs](https://github.com/ntsc-rs) · [@lukaszomasta](https://github.com/lukaszomasta) · [@Kemerd](https://github.com/Kemerd) · [@werman](https://github.com/werman) · [@lucianodato](https://github.com/lucianodato) · [@ZL-Audio](https://github.com/ZL-Audio) · [@michaelwillis](https://github.com/michaelwillis) · [@surge-synthesizer](https://github.com/surge-synthesizer) · [@jerryuhoo](https://github.com/jerryuhoo) · [@mzuther](https://github.com/mzuther) · [@igorski](https://github.com/igorski) · [@Alex25820](https://github.com/Alex25820) · [@luciansofronie](https://github.com/luciansofronie) · [@eryukselaskar](https://github.com/eryukselaskar)

[La lista completa, con licencias](../PLUGIN_CREDITS.md)

## Ven a construirlo con nosotros

Vibe Editor es gratis, su código es abierto y queda mucho por mejorar. Todo el mundo es bienvenido, tanto si programas como si solo editas. Pruébalo y [cuéntanos qué falló](https://github.com/pzxe/vibe-editor/issues), escribe una idea, corrige una traducción o cambia el código. También puedes copiar el proyecto y crear algo propio. [Cómo contribuir](../../CONTRIBUTING.md)

## Ayuda e ideas

Abre **Acerca de** en el panel para informar de un problema o enviar una idea, o escribe en la [página de Issues](https://github.com/pzxe/vibe-editor/issues). Si Vibe Editor te ayuda, una estrella ayuda a que otros lo encuentren.

[Guía del usuario](../USER_GUIDE.md) · [Problemas y respuestas](../TROUBLESHOOTING.md) · [Qué ha cambiado](../../CHANGELOG.md) · [Para desarrolladores](../DEVELOPMENT.md) · [Seguridad](../../SECURITY.md) · [Contribuir](../../CONTRIBUTING.md)

## Licencia

[Apache License 2.0](../../LICENSE). Vibe Editor es un proyecto independiente. No está creado, respaldado ni apoyado por Adobe ni por Anthropic. Premiere Pro es una marca comercial de Adobe, y Claude es una marca comercial de Anthropic. Necesitas tu propio Premiere Pro con licencia.
