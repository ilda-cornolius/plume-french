"use client";

import { createContext, Fragment, useContext, useEffect, useSyncExternalStore } from "react";
import {
  DEFAULT_LANG,
  LANGUAGES,
  LANGUAGE_META,
  LANGUAGE_STORAGE_KEY,
  normalizeLang,
  type Lang,
} from "@/lib/language";

const EVENT = "lune-language";
const Initial = createContext<Lang>(DEFAULT_LANG);
/** Language of the scope a component mounted in. */
const Scoped = createContext<Lang | null>(null);
let memory: Lang | null = null;

function writeCookie(lang: Lang) {
  // Read by the root layout so the next page load renders in this language.
  document.cookie = `${LANGUAGE_STORAGE_KEY}=${lang}; path=/; max-age=31536000; samesite=lax`;
}

function readLanguage(): Lang {
  if (memory) return memory;
  try {
    return normalizeLang(localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    const hit = document.cookie.match(new RegExp(`(?:^|; )${LANGUAGE_STORAGE_KEY}=(\\w+)`));
    return normalizeLang(hit?.[1]);
  }
}

function setLanguage(lang: Lang) {
  memory = lang;
  writeCookie(lang);
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // private mode: the cookie and memory keep the choice
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(fn: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== LANGUAGE_STORAGE_KEY) return;
    memory = null;
    fn();
  };
  window.addEventListener(EVENT, fn);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener("storage", onStorage);
  };
}

function useCurrent(): Lang {
  const initial = useContext(Initial);
  return useSyncExternalStore(subscribe, readLanguage, () => initial);
}

export function LanguageProvider({ initial, children }: { initial: Lang; children: React.ReactNode }) {
  return <Initial.Provider value={initial}>{children}</Initial.Provider>;
}

/** The learning language. Capture it in closures so late writes stay in that language. */
export function useLanguage(): Lang {
  const scoped = useContext(Scoped);
  const current = useCurrent();
  return scoped ?? current;
}

/** Remounts page content per language so state never carries across. */
export function LanguageScope({ children }: { children: React.ReactNode }) {
  const lang = useCurrent();
  useEffect(() => {
    document.documentElement.dataset.learn = lang;
    if (readLanguage() === lang) writeCookie(lang);
    document.title = `Lune — ${LANGUAGE_META[lang].name} writing practice`;
  }, [lang]);
  return <Scoped.Provider value={lang}>
      <Fragment key={lang}>{children}</Fragment>
    </Scoped.Provider>;
}

export function LanguageToggle() {
  const lang = useLanguage();
  return (
    <div
      role="group"
      aria-label="Learning language"
      data-testid="language-toggle"
      className="flex shrink-0 rounded-full border border-[var(--line)] bg-ink-2/70 p-0.5"
    >
      {LANGUAGES.map((code) => (
        <button
          key={code}
          type="button"
          aria-pressed={lang === code}
          data-lang={code}
          onClick={() => setLanguage(code)}
          className={`min-h-8 rounded-full px-2.5 text-xs font-semibold transition sm:px-3 sm:text-sm ${
            lang === code ? "bg-paper text-ink" : "text-mist hover:text-paper"
          }`}
        >
          {LANGUAGE_META[code].name}
        </button>
      ))}
    </div>
  );
}

export function LanguageCredits() {
  const lang = useLanguage();
  if (lang !== "ja") return null;
  return (
    <footer className="mx-auto max-w-3xl px-4 pb-6 pt-2 text-center text-[11px] text-mist/50">
      Extended dictionary from{" "}
      <a className="underline" href="https://www.edrdg.org/edrdg/licence.html" target="_blank" rel="noreferrer">
        JMdict
      </a>{" "}
      © Electronic Dictionary Research and Development Group, CC BY-SA 4.0.
    </footer>
  );
}
