// Turning keys and bridge sentences into the chosen language. No React and no files here, so it
// can be tested on its own.
import { en } from "./en.ts";
import type { MessageKey, Messages } from "./en.ts";
import { PHRASES } from "./phrases.ts";

export interface Language {
  code: string;
  /** the language's own name for itself */
  name: string;
  dir: "ltr" | "rtl";
  /** translated by machine and not yet checked by a speaker */
  draft: boolean;
}

/** What a file in locales/ holds. */
export interface Locale {
  ui: Messages;
  bridge: Record<string, string>;
}

export const LANGUAGES: readonly Language[] = [
  { code: "en", name: "English", dir: "ltr", draft: false },
  { code: "ar", name: "العربية", dir: "rtl", draft: true },
  { code: "bn", name: "বাংলা", dir: "ltr", draft: true },
  { code: "de", name: "Deutsch", dir: "ltr", draft: true },
  { code: "es", name: "Español", dir: "ltr", draft: true },
  { code: "fa", name: "فارسی", dir: "rtl", draft: true },
  { code: "fr", name: "Français", dir: "ltr", draft: true },
  { code: "hi", name: "हिन्दी", dir: "ltr", draft: true },
  { code: "id", name: "Bahasa Indonesia", dir: "ltr", draft: true },
  { code: "it", name: "Italiano", dir: "ltr", draft: true },
  { code: "ja", name: "日本語", dir: "ltr", draft: true },
  { code: "ko", name: "한국어", dir: "ltr", draft: true },
  { code: "nl", name: "Nederlands", dir: "ltr", draft: true },
  { code: "pl", name: "Polski", dir: "ltr", draft: true },
  { code: "pt", name: "Português (Brasil)", dir: "ltr", draft: true },
  { code: "ru", name: "Русский", dir: "ltr", draft: true },
  { code: "th", name: "ไทย", dir: "ltr", draft: true },
  { code: "tr", name: "Türkçe", dir: "ltr", draft: true },
  { code: "ur", name: "اردو", dir: "rtl", draft: true },
  { code: "vi", name: "Tiếng Việt", dir: "ltr", draft: true },
  { code: "zh-Hans", name: "简体中文", dir: "ltr", draft: true },
  { code: "zh-Hant", name: "繁體中文", dir: "ltr", draft: true },
];

/** The first of the person's preferred languages that exists here, else English. */
export function pickLanguage(preferred: readonly string[]): string {
  for (const tag of preferred) {
    const lower = tag.toLowerCase();
    if (lower === "zh" || lower.startsWith("zh-")) return /hant|-tw|-hk|-mo/.test(lower) ? "zh-Hant" : "zh-Hans";
    const base = lower.split("-")[0];
    const found = LANGUAGES.find((language) => language.code === base);
    if (found) return found.code;
  }
  return "en";
}

type Values = Record<string, string | number>;
const PLACEHOLDER = /\{([a-z]+\d?)\}/gi;

/** Names, times and numbers keep their own direction inside a right-to-left sentence. */
const isolate = (value: string, rtl: boolean) => (rtl ? `\u2068${value}\u2069` : value);

const fill = (template: string, values: Values, rtl: boolean) =>
  template.replace(PLACEHOLDER, (whole, name: string) => (name in values ? isolate(String(values[name]), rtl) : whole));

const kindOf = (name: string) => name.replace(/\d$/, "");
const SHAPES: Record<string, string> = {
  t: "[\\d:;]+",
  n: "[\\d.]+",
  track: '[^"]+',
  // these two are phrases themselves and are translated in turn
  clip: '".+" on [^"]+|a clip that is no longer on the timeline',
  what: ".+ › .+|a setting",
};

interface Pattern {
  phrase: string;
  regex: RegExp;
  names: string[];
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PATTERNS: Pattern[] = PHRASES.filter((phrase) => phrase.includes("{"))
  .map((phrase) => {
    const names: string[] = [];
    const parts = phrase.split(/\{([a-z]+\d?)\}/i);
    const source = parts.map((part, index) => {
      if (index % 2 === 0) return escape(part);
      names.push(part);
      return `(${SHAPES[kindOf(part)] ?? ".+"})`;
    });
    return { phrase, names, regex: new RegExp(`^${source.join("")}$`, "s") };
  })
  // the most specific sentence first
  .sort((a, b) => b.phrase.replace(PLACEHOLDER, "").length - a.phrase.replace(PLACEHOLDER, "").length);

export interface Translator {
  /** interface text */
  t: (key: MessageKey, values?: Values) => string;
  /** a sentence the bridge wrote; comes back unchanged when it is not a known one */
  tb: (text: string) => string;
}

export function makeTranslator(locale: Locale | null, dir: "ltr" | "rtl"): Translator {
  const rtl = dir === "rtl";
  const t: Translator["t"] = (key, values = {}) => fill(locale?.ui[key] ?? en[key], values, rtl);
  const tb: Translator["tb"] = (text) => {
    if (!locale) return text;
    if (Object.hasOwn(locale.bridge, text)) return locale.bridge[text]!;
    for (const { phrase, regex, names } of PATTERNS) {
      const template = locale.bridge[phrase];
      const match = template ? regex.exec(text) : null;
      if (!template || !match) continue;
      const values: Values = {};
      names.forEach((name, index) => {
        const raw = match[index + 1]!;
        const kind = kindOf(name);
        values[name] = kind === "clip" || kind === "what" || kind === "reason" ? tb(raw) : kind === "tools" ? raw.split(", ").map(tb).join(rtl ? "، " : ", ") : raw;
      });
      return fill(template, values, rtl);
    }
    return text;
  };
  return { t, tb };
}
