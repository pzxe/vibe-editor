// The chosen language, for every part of the interface. English is built in; another language's
// file is fetched from the bridge only when it is chosen.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { LANGUAGES, makeTranslator, pickLanguage } from "./translate.ts";
import type { Language, Locale, Translator } from "./translate.ts";

const FILES = import.meta.glob<Locale>("./locales/*.json", { import: "default" });
const LANGUAGE_KEY = "vibe.ui.language";

function savedLanguage(): string {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (saved && LANGUAGES.some((language) => language.code === saved)) return saved;
  } catch {
    /* storage unavailable: use the computer's language */
  }
  return pickLanguage(navigator.languages ?? [navigator.language]);
}

interface I18n extends Translator {
  language: Language;
  setLanguage: (code: string) => void;
}

const Context = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [wanted, setWanted] = useState(savedLanguage);
  // what is on screen changes only when the file has arrived, so half a language never shows
  const [shown, setShown] = useState<{ code: string; locale: Locale | null } | null>(null);

  useEffect(() => {
    let live = true;
    const load = wanted === "en" ? Promise.resolve(null) : (FILES[`./locales/${wanted}.json`]?.() ?? Promise.resolve(null));
    load.then(
      (locale) => live && setShown({ code: locale ? wanted : "en", locale }),
      () => live && setShown((current) => current ?? { code: "en", locale: null }),
    );
    return () => {
      live = false;
    };
  }, [wanted]);

  const setLanguage = useCallback((code: string) => {
    try {
      localStorage.setItem(LANGUAGE_KEY, code);
    } catch {
      /* storage unavailable: the choice lasts for this page only */
    }
    setWanted(code);
  }, []);

  const value = useMemo<I18n | null>(() => {
    if (!shown) return null;
    const language = LANGUAGES.find((candidate) => candidate.code === shown.code) ?? LANGUAGES[0]!;
    return { ...makeTranslator(shown.locale, language.dir), language, setLanguage };
  }, [shown, setLanguage]);

  useEffect(() => {
    if (!value) return;
    document.documentElement.lang = value.language.code;
    document.documentElement.dir = value.language.dir;
  }, [value]);

  return value && <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(Context);
  if (!value) throw new Error("useI18n needs I18nProvider");
  return value;
}
