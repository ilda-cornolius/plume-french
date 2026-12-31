/**
 * Shared learning-language helpers for client and server code.
 *
 * To make a feature language-aware:
 * - client: `const lang = useLanguage()` from `@/components/LanguageProvider`
 * - requests: wrap every API URL with `withLang(url, lang)`
 * - server: read it with `langFromRequest(req, body)`
 * - storage: `langKey(base, lang)` on the device, `ownerForLang(id, lang)` in the DB
 * French is the default everywhere, so requests and keys without a language stay French.
 */

export const LANGUAGES = ["fr", "ja"] as const;
export type Lang = (typeof LANGUAGES)[number];
export const DEFAULT_LANG: Lang = "fr";

export const LANGUAGE_STORAGE_KEY = "lune_language";

export type LanguageMeta = {
  code: Lang;
  /** English name shown in the interface. */
  name: string;
  nativeName: string;
  /** BCP 47 tag for `lang` attributes and speech. */
  bcp47: string;
  short: string;
  defaultAnkiDeck: string;
  ankiTags: string[];
  nav: { write: string; talk: string; notebook: string; anki: string; review: string };
};

export const LANGUAGE_META: Record<Lang, LanguageMeta> = {
  fr: {
    code: "fr",
    name: "French",
    nativeName: "français",
    bcp47: "fr-FR",
    short: "FR",
    defaultAnkiDeck: "Lune · Appris",
    ankiTags: ["lune"],
    nav: {
      write: "Écrire",
      talk: "Parler",
      notebook: "Cahier",
      anki: "Anki",
      review: "Réviser",
    },
  },
  ja: {
    code: "ja",
    name: "Japanese",
    nativeName: "日本語",
    bcp47: "ja-JP",
    short: "JA",
    defaultAnkiDeck: "Lune · 日本語",
    ankiTags: ["lune", "japanese"],
    nav: {
      write: "書く",
      talk: "話す",
      notebook: "ノート",
      anki: "Anki",
      review: "復習",
    },
  },
};

/** Deck created before the rename. Collections that have it keep using it. */
export const LEGACY_ANKI_DECK = "Plume · Appris";

export function normalizeLang(value: unknown): Lang {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value)
    ? (value as Lang)
    : DEFAULT_LANG;
}

export function langMeta(lang: Lang): LanguageMeta {
  return LANGUAGE_META[normalizeLang(lang)];
}

export function langFromRequest(req: Request, body?: unknown): Lang {
  const fromBody = (body as { lang?: unknown } | null | undefined)?.lang;
  if (typeof fromBody === "string") return normalizeLang(fromBody);
  try {
    return normalizeLang(new URL(req.url).searchParams.get("lang"));
  } catch {
    return DEFAULT_LANG;
  }
}

export function withLang(url: string, lang: Lang): string {
  if (lang === DEFAULT_LANG) return url;
  return `${url}${url.includes("?") ? "&" : "?"}lang=${lang}`;
}

/** Device storage key. French keeps the original key so existing data stays put. */
export function langKey(base: string, lang: Lang): string {
  return lang === DEFAULT_LANG ? base : `${base}:${lang}`;
}

/**
 * Storage owner for one language. French rows keep their owner id; other
 * languages get a separate namespace, which needs no schema migration.
 */
export function ownerForLang(ownerId: string, lang: Lang): string {
  return lang === DEFAULT_LANG ? ownerId : `${ownerId}#lang=${lang}`;
}

/** True while an IME is composing, including Safari's keyCode 229 after compositionend. */
export function isImeComposing(e: {
  keyCode?: number;
  nativeEvent?: { isComposing?: boolean; keyCode?: number };
  isComposing?: boolean;
}): boolean {
  return Boolean(
    e.isComposing ||
      e.nativeEvent?.isComposing ||
      e.keyCode === 229 ||
      e.nativeEvent?.keyCode === 229
  );
}

export function quoteIn(text: string, lang: Lang): string {
  return lang === "ja" ? `「${text}」` : `« ${text} »`;
}
