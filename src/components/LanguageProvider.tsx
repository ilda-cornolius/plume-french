"use client";

import { Fragment, useEffect, useSyncExternalStore } from "react";
import {
  DEFAULT_LANG,
  LANGUAGES,
  LANGUAGE_META,
  LANGUAGE_STORAGE_KEY,
  normalizeLang,
  type Lang,
} from "@/lib/language";

const EVENT = "lune-language";
let memory: Lang = DEFAULT_LANG;

export function readLanguage(): Lang {
  try {
    return normalizeLang(localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return memory;
  }
}

export function setLanguage(lang: Lang) {
  memory = lang;
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // private mode: keep the choice for this visit
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(fn: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === LANGUAGE_STORAGE_KEY) fn();
  };
  window.addEventListener(EVENT, fn);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener("storage", onStorage);
  };
}

/** The learning language. Capture it in closures so late writes stay in that language. */
export function useLanguage(): Lang {
  return useSyncExternalStore(subscribe, readLanguage, () => DEFAULT_LANG);
}

/** Remounts page content per language so state never carries across. */
export function LanguageScope({ children }: { children: React.ReactNode }) {
  const lang = useLanguage();
  useEffect(() => {
    document.documentElement.dataset.learn = lang;
    document.documentElement.removeAttribute("data-learn-pending");
    document.title = `Lune — ${LANGUAGE_META[lang].name} writing practice`;
  }, [lang]);
  return <Fragment key={lang}>{children}</Fragment>;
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
