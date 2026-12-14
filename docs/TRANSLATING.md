# Translating Vibe Editor

Each language is one file, `packages/ui/src/i18n/locales/<code>.json`, with two parts:

- `ui`: the interface's own text, by key. The English is in `packages/ui/src/i18n/en.ts`.
- `bridge`: sentences that come from the bridge, with the English sentence as the key.

## Checking or correcting a language

You only change the text on the right of each line. Keep everything in `{curly brackets}` exactly as it is; you may move it within the sentence. Then:

```powershell
cd packages/ui
```

```powershell
node test/check-locale.mjs ar
```

When a speaker of the language has read the whole file, set `draft: false` for it in `packages/ui/src/i18n/translate.ts`. That removes the "machine draft" note in Settings.

Please read the lines about removing clips, checkpoints and undo with most care: people decide from them.

## Adding a language

Copy `locales/de.json`, translate it, and add the language to `LANGUAGES` in `translate.ts` with its own name and its direction (`ltr` or `rtl`). The check and the tests tell you what is missing.

## Adding text to the interface

Add it to `en.ts`, use it with `t("the.key")`, and add it to every language file; the tests fail until it is there. Word sentences with numbers so that no word depends on the number. If the bridge says something new to people, add the sentence to `phrases.ts`.
