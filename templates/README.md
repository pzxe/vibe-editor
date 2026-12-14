# Graphic templates

Each `.html` file here is a graphic Vibe Editor can render to a video with transparency. The
list of templates and the settings each one takes is in `packages/renderer/src/templates.ts`.

## What a template is

A page that draws itself for any moment it is asked for.

- `window.VIBE` is set before the page runs: `{ width, height, fps, frames, durationSeconds, params }`.
- Define `window.vibeFrame = (seconds, frameNumber) => { ... }`. It is called once per frame,
  in order, and must make the page show that moment. Draw from the time you are given: no
  clocks, timers or `Math.random()`.
- CSS animations and Web Animations also work. They are paused and set to each frame's time.
- `vibeFrame` may return a string naming the picture's state (`"v=5"`). While it returns the
  same string, the renderer reuses the last frame instead of drawing again, which makes long
  graphics that mostly stand still quick to render. Return nothing while anything is moving.
- A state that begins with `loop:` names a picture that will come back, such as one of a few grain
  pictures. The renderer keeps a small number of them and does not draw them again.
- `vibeFrame` may be `async`, for example to wait until a picture has been opened.
- The background is transparent. Leave it that way unless the graphic should cover the picture.

## What a template cannot do

The page is drawn in an isolated browser with no network and no access to files. It can use
inline script and style, `data:` pictures and fonts, and the fonts installed on the computer.
Anything loaded from a URL will not appear.

`_lib.js` is put in front of every built-in template (helpers for easing, placement and bursts).

## Adding one

1. Write `templates/<id>.html`.
2. Describe it in `packages/renderer/src/templates.ts`: `title` and `summary` are for the person (the
   Tools view), `description` is for Claude. Set `timed` if it has moments in its settings, `soft` if
   it covers the whole picture with colour or grain, `pictures` if its `pictures` setting holds ids of
   attached or library pictures (the page receives `data:` pictures). `caution` returns a sentence the
   person should be told about the chosen settings.
3. Add the title and summary to `packages/ui/src/i18n/phrases.ts` and every language file.
4. Give it its smallest settings in `packages/renderer/test/render.test.ts`, and look at the result in
   a wide and a tall picture, with long words and with right-to-left text.
