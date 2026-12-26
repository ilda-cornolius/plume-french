/** Remember which Anki deck later card saves should use. */

export const DEFAULT_ANKI_SAVE_DECK = "Plume · Appris";
export const ANKI_SAVE_DECK_KEY = "plume_anki_save_deck";
export const ANKI_DECK_NAMES_KEY = "plume_anki_deck_names";
export const ANKI_SAVE_DECK_EVENT = "plume-anki-save-deck";

function uniqueNames(names: string[]): string[] {
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (!name || out.includes(name)) continue;
    out.push(name);
  }
  if (!out.includes(DEFAULT_ANKI_SAVE_DECK)) {
    out.unshift(DEFAULT_ANKI_SAVE_DECK);
  }
  return out;
}

export function readAnkiSaveDeck(): string {
  if (typeof window === "undefined") return DEFAULT_ANKI_SAVE_DECK;
  try {
    const value = localStorage.getItem(ANKI_SAVE_DECK_KEY)?.trim();
    return value || DEFAULT_ANKI_SAVE_DECK;
  } catch {
    return DEFAULT_ANKI_SAVE_DECK;
  }
}

export function writeAnkiSaveDeck(name: string): string {
  const next = name.trim() || DEFAULT_ANKI_SAVE_DECK;
  try {
    localStorage.setItem(ANKI_SAVE_DECK_KEY, next);
  } catch {
    // private mode
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(ANKI_SAVE_DECK_EVENT));
  }
  return next;
}

export function readCachedAnkiDeckNames(): string[] {
  if (typeof window === "undefined") return [DEFAULT_ANKI_SAVE_DECK];
  try {
    const raw = localStorage.getItem(ANKI_DECK_NAMES_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    const names = Array.isArray(parsed)
      ? parsed.filter((n): n is string => typeof n === "string")
      : [];
    return uniqueNames(names);
  } catch {
    return [DEFAULT_ANKI_SAVE_DECK];
  }
}

export function writeCachedAnkiDeckNames(names: string[]): string[] {
  const next = uniqueNames(names);
  try {
    localStorage.setItem(ANKI_DECK_NAMES_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

let deckNamesPromise: Promise<string[]> | null = null;

export async function loadAnkiDeckNames(): Promise<string[]> {
  if (deckNamesPromise) return deckNamesPromise;
  deckNamesPromise = (async () => {
    try {
      const res = await fetch("/api/anki/sync", { credentials: "include" });
      const data = await res.json();
      const names = Array.isArray(data?.collection?.decks)
        ? data.collection.decks
            .map((d: { name?: string }) => String(d?.name || "").trim())
            .filter(Boolean)
        : [];
      return writeCachedAnkiDeckNames(names);
    } catch {
      deckNamesPromise = null;
      return readCachedAnkiDeckNames();
    }
  })();
  return deckNamesPromise;
}
