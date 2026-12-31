/**
 * Anki sync for the interface. Sync is rate limited, so switching languages
 * reuses the collection fetched moments earlier for the other language.
 */
import type { AnkiCollectionData, AnkiNoteSummary } from "./ankiweb";
import { DEMO_COLLECTION } from "./demo-decks";
import { JA_DEMO_COLLECTION } from "./ja/demo-decks";
import { hasJapanese } from "./ja/kana";
import { onAnkiWrite } from "./lang-fetch";
import { withLang, type Lang } from "./language";

type Payload = { demo?: boolean; collection?: AnkiCollectionData; error?: string };

let last: { lang: Lang; at: number; data: Payload } | null = null;

function forgetAnkiSync() {
  last = null;
}
onAnkiWrite.run = forgetAnkiSync;

export async function syncAnki<T>(lang: Lang): Promise<T> {
  if (last && last.lang !== lang && Date.now() - last.at < 60_000) {
    const data = last.data.demo
      ? { ...last.data, collection: lang === "ja" ? JA_DEMO_COLLECTION : DEMO_COLLECTION }
      : last.data;
    last = { lang, at: last.at, data };
    return data as T;
  }
  last = null;
  const res = await window.fetch(withLang("/api/anki/sync", lang), { credentials: "include" });
  const data = (await res.json()) as Payload;
  if (!data.collection) {
    throw new Error(data.error || "Could not load cards.");
  }
  last = { lang, at: Date.now(), data };
  return data as T;
}

const JA_DECK = /japan|nihongo|jlpt|kanji|\bn[1-5]\b/i;

/** Cards in a live collection that belong to Japanese study. */
export function japaneseNotes(notes: AnkiNoteSummary[]): AnkiNoteSummary[] {
  return notes.filter(
    (n) =>
      n.tags?.includes("japanese") ||
      JA_DECK.test(n.deckName) ||
      hasJapanese(n.deckName) ||
      hasJapanese(n.fields.slice(0, 2).join(" "))
  );
}
