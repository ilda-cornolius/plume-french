/** Remember which Anki deck later card saves should use, per language. */
import { DEFAULT_LANG, LANGUAGE_META, LEGACY_ANKI_DECK, langKey, langMeta, type Lang } from "./language";
import { syncAnki } from "./anki-sync-client";

export const DEFAULT_ANKI_SAVE_DECK = LANGUAGE_META.fr.defaultAnkiDeck;
export const ANKI_SAVE_DECK_KEY = "plume_anki_save_deck";
export const ANKI_DECK_NAMES_KEY = "plume_anki_deck_names";
export const ANKI_SAVE_DECK_EVENT = "plume-anki-save-deck";

const LIVE_KEY = "lune_anki_decks_live";

function storedNames(lang: Lang): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(langKey(ANKI_DECK_NAMES_KEY, lang));
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    const names = Array.isArray(parsed) ? parsed.filter((n): n is string => typeof n === "string") : [];
    return localStorage.getItem(LIVE_KEY) ? names : names.filter((n) => n !== LEGACY_ANKI_DECK);
  } catch {
    return [];
  }
}

/** Keeps feeding the pre-rename deck when the collection has one. */
export function resolveDefaultDeck(lang: Lang, names: string[]): string {
  const fallback = langMeta(lang).defaultAnkiDeck;
  return lang === "fr" && names.includes(LEGACY_ANKI_DECK) && !names.includes(fallback)
    ? LEGACY_ANKI_DECK
    : fallback;
}

function uniqueNames(names: string[], lang: Lang): string[] {
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (!name || out.includes(name)) continue;
    out.push(name);
  }
  const fallback = resolveDefaultDeck(lang, out);
  if (!out.includes(fallback)) {
    out.unshift(fallback);
  }
  return out;
}

export function readAnkiSaveDeck(lang: Lang = DEFAULT_LANG): string {
  if (typeof window === "undefined") return langMeta(lang).defaultAnkiDeck;
  const fallback = resolveDefaultDeck(lang, storedNames(lang));
  try {
    const value = localStorage.getItem(langKey(ANKI_SAVE_DECK_KEY, lang))?.trim();
    return value || fallback;
  } catch {
    return fallback;
  }
}

export function writeAnkiSaveDeck(name: string, lang: Lang = DEFAULT_LANG): string {
  const next = name.trim() || resolveDefaultDeck(lang, storedNames(lang));
  try {
    localStorage.setItem(langKey(ANKI_SAVE_DECK_KEY, lang), next);
  } catch {
    // private mode
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(ANKI_SAVE_DECK_EVENT));
  }
  return next;
}

export function readCachedAnkiDeckNames(lang: Lang = DEFAULT_LANG): string[] {
  return uniqueNames(storedNames(lang), lang);
}

export function writeCachedAnkiDeckNames(names: string[], lang: Lang = DEFAULT_LANG, demo = false): string[] {
  // Older versions cached the pre-rename default for everyone, so only a live
  // collection proves that deck exists. The server applies the same mapping.
  const next = uniqueNames(demo ? names.filter((n) => n !== LEGACY_ANKI_DECK) : names, lang);
  try {
    localStorage.setItem(langKey(ANKI_DECK_NAMES_KEY, lang), JSON.stringify(next));
    if (lang === "fr" && !demo) localStorage.setItem(LIVE_KEY, "1");
  } catch {
    // ignore
  }
  return next;
}

const deckNamesPromise: Partial<Record<Lang, Promise<string[]>>> = {};

export async function loadAnkiDeckNames(lang: Lang = DEFAULT_LANG): Promise<string[]> {
  const pending = deckNamesPromise[lang];
  if (pending) return pending;
  const run = (async () => {
    try {
      const data = await syncAnki<{ demo?: boolean; collection: { decks: { name?: string }[] } }>(lang);
      const names: string[] = Array.isArray(data?.collection?.decks)
        ? data.collection.decks
            .map((d: { name?: string }) => String(d?.name || "").trim())
            .filter(Boolean)
        : [];
      return writeCachedAnkiDeckNames(names, lang, data?.demo !== false);
    } catch {
      delete deckNamesPromise[lang];
      return readCachedAnkiDeckNames(lang);
    }
  })();
  deckNamesPromise[lang] = run;
  return run;
}
