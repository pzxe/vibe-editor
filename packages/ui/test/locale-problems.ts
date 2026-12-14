import fs from "node:fs";
import { en } from "../src/i18n/en.ts";
import { PHRASES } from "../src/i18n/phrases.ts";

const placeholders = (text: string) => [...text.matchAll(/\{[a-z]+\d?\}/gi)].map((match) => match[0]).sort().join(" ");

/** Missing, extra or empty texts and changed {placeholders} in one language file. */
export function localeProblems(code: string): string[] {
  let locale: { ui?: Record<string, unknown>; bridge?: Record<string, unknown> };
  try {
    locale = JSON.parse(fs.readFileSync(new URL(`../src/i18n/locales/${code}.json`, import.meta.url), "utf8"));
  } catch (error) {
    return [`cannot be read: ${(error as Error).message}`];
  }
  const problems: string[] = [];
  const compare = (part: string, source: Record<string, string>, translated: Record<string, unknown> = {}) => {
    for (const [key, english] of Object.entries(source)) {
      const text = translated[key];
      if (typeof text !== "string" || text.trim() === "") problems.push(`${part}: missing ${key}`);
      else if (placeholders(text) !== placeholders(english)) problems.push(`${part}: placeholders differ in ${key}`);
      else if (/[<>]/.test(text)) problems.push(`${part}: markup in ${key}`);
    }
    for (const key of Object.keys(translated)) if (!Object.hasOwn(source, key)) problems.push(`${part}: unknown ${key}`);
  };
  compare("ui", en, locale.ui);
  compare("bridge", Object.fromEntries(PHRASES.map((phrase) => [phrase, phrase])), locale.bridge);
  return problems;
}
