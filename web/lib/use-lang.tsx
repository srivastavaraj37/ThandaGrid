"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { type Lang, LANGS, type StringKey, translate } from "./i18n";

interface LangCtx {
  lang: Lang;
  chosen: boolean; // false until the family picks a language on the first screen
  setLang: (l: Lang) => void;
  t: (key: StringKey, params?: Record<string, string | number>) => string;
  speechLang: string;
}

const Ctx = createContext<LangCtx | null>(null);

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("hi");
  const [chosen, setChosen] = useState(true);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("tg-lang") as Lang | null;
      if (saved && LANGS.some((l) => l.id === saved)) setLangState(saved);
      else setChosen(false);
    } catch {
      setChosen(false);
    }
  }, []);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    setChosen(true);
    try {
      localStorage.setItem("tg-lang", l);
    } catch {}
  }, []);
  const t = useCallback((key: StringKey, params?: Record<string, string | number>) => translate(lang, key, params), [lang]);
  const speechLang = LANGS.find((l) => l.id === lang)!.speech;
  return <Ctx.Provider value={{ lang, chosen, setLang, t, speechLang }}>{children}</Ctx.Provider>;
}

export function useLang(): LangCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useLang outside LangProvider");
  return c;
}
