import { langKey, withLang, type Lang } from "@/lib/language";

/** Device + owner flash-card storage for in-app study. */

export type StudyCard = {
  front: string;
  meaning: string;
  pronunciation: string;
  source?: string;
  updatedAt: string;
};

const STORAGE_KEY = "plume_flash_cards_v1";
export const FLASH_CARDS_EVENT = "plume-flash-cards";

function nowIso(): string {
  return new Date().toISOString();
}

function frontKey(front: string): string {
  return front.trim().toLowerCase();
}

function cleanCard(raw: Partial<StudyCard> | null | undefined): StudyCard | null {
  const front = String(raw?.front || "").trim().slice(0, 400);
  const meaning = String(raw?.meaning || "").trim().slice(0, 800);
  if (!front || !meaning) return null;
  return {
    front,
    meaning,
    pronunciation: String(raw?.pronunciation || "").trim().slice(0, 64),
    source: raw?.source ? String(raw.source).slice(0, 32) : undefined,
    updatedAt: raw?.updatedAt || nowIso(),
  };
}

export function loadLocalFlashCards(lang: Lang): StudyCard[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(langKey(STORAGE_KEY, lang));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const cards: StudyCard[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      const card = cleanCard(item as Partial<StudyCard>);
      if (!card) continue;
      const key = frontKey(card.front);
      if (seen.has(key)) continue;
      seen.add(key);
      cards.push(card);
    }
    return cards;
  } catch {
    return [];
  }
}

export function saveLocalFlashCards(cards: StudyCard[], lang: Lang): void {
  if (typeof window === "undefined") return;
  try {
    const next = JSON.stringify(cards.slice(0, 400));
    if (localStorage.getItem(langKey(STORAGE_KEY, lang)) === next) return;
    localStorage.setItem(langKey(STORAGE_KEY, lang), next);
    window.dispatchEvent(new Event(FLASH_CARDS_EVENT));
  } catch {
    // ignore quota / private mode
  }
}

export function mergeFlashCards(
  primary: StudyCard[],
  extra: StudyCard[]
): StudyCard[] {
  const map = new Map<string, StudyCard>();
  for (const card of [...primary, ...extra]) {
    const clean = cleanCard(card);
    if (!clean) continue;
    const key = frontKey(clean.front);
    const prev = map.get(key);
    if (!prev) {
      map.set(key, clean);
      continue;
    }
    const newer =
      Date.parse(clean.updatedAt) >= Date.parse(prev.updatedAt) ? clean : prev;
    const older = newer === clean ? prev : clean;
    map.set(key, {
      ...newer,
      meaning: newer.meaning || older.meaning,
      pronunciation: newer.pronunciation || older.pronunciation,
      source: newer.source || older.source,
    });
  }
  return [...map.values()].sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
  );
}

export function upsertLocalFlashCards(
  inputs: Array<{
    front: string;
    meaning: string;
    pronunciation?: string;
    source?: string;
  }>,
  lang: Lang
): StudyCard[] {
  const incoming = inputs
    .map((c) =>
      cleanCard({
        ...c,
        updatedAt: nowIso(),
      })
    )
    .filter((c): c is StudyCard => Boolean(c));
  const next = mergeFlashCards(incoming, loadLocalFlashCards(lang));
  saveLocalFlashCards(next, lang);
  return next;
}

type ServerCard = {
  front: string;
  meaning: string;
  pronunciation?: string | null;
  source?: string | null;
  updatedAt?: string;
};

function fromServer(card: ServerCard): StudyCard | null {
  return cleanCard({
    front: card.front,
    meaning: card.meaning,
    pronunciation: card.pronunciation || "",
    source: card.source || undefined,
    updatedAt: card.updatedAt || nowIso(),
  });
}

async function postCards(
  cards: Array<{
    front: string;
    meaning: string;
    pronunciation?: string;
    source?: string;
  }>,
  lang: Lang
): Promise<StudyCard[] | null> {
  try {
    const res = await fetch(withLang("/api/flash-cards", lang), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cards }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { cards?: ServerCard[] };
    return (data.cards || [])
      .map(fromServer)
      .filter((c): c is StudyCard => Boolean(c));
  } catch {
    return null;
  }
}

/** Keep the card on this device, then copy it into owner storage when available. */
export async function rememberFlashCards(
  inputs: Array<{
    front: string;
    meaning: string;
    pronunciation?: string;
    source?: string;
  }>,
  lang: Lang
): Promise<StudyCard[]> {
  const local = upsertLocalFlashCards(inputs, lang);
  const remote = await postCards(inputs, lang);
  if (remote) {
    const merged = mergeFlashCards(remote, local);
    saveLocalFlashCards(merged, lang);
    return merged;
  }
  return local;
}

/** Load study cards: device copy first, then merge owner storage. */
export async function loadStudyCards(lang: Lang): Promise<{
  cards: StudyCard[];
  ownerLabel: string | null;
}> {
  const local = loadLocalFlashCards(lang);
  try {
    const res = await fetch(withLang("/api/flash-cards", lang), { credentials: "include" });
    if (!res.ok) {
      return { cards: local, ownerLabel: null };
    }
    const data = (await res.json()) as {
      cards?: ServerCard[];
      ownerLabel?: string;
    };
    const remote = (data.cards || [])
      .map(fromServer)
      .filter((c): c is StudyCard => Boolean(c));
    const merged = mergeFlashCards(remote, local);
    saveLocalFlashCards(merged, lang);
    const remoteKeys = new Set(remote.map((c) => frontKey(c.front)));
    const missing = merged.filter((c) => !remoteKeys.has(frontKey(c.front)));
    if (missing.length) {
      const synced = await postCards(missing, lang);
      if (synced) {
        const next = mergeFlashCards(synced, merged);
        saveLocalFlashCards(next, lang);
        return { cards: next, ownerLabel: data.ownerLabel || null };
      }
    }
    return { cards: merged, ownerLabel: data.ownerLabel || null };
  } catch {
    return { cards: local, ownerLabel: null };
  }
}
