/** On-device Cahier history and decks. Used when the server database is missing. */

import { DEFAULT_LANG, langKey, type Lang } from "./language";

export type CahierMessage = {
  role: "user" | "assistant";
  content: string;
  original?: string;
  intent?: string;
};

export type CahierChat = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  preview: string | null;
  messages: CahierMessage[];
};

export type LocalDeckCard = {
  id: string;
  front: string;
  back: string;
  tags: string[];
};

export type LocalDeck = {
  id: string;
  title: string;
  cardCount: number;
  sourceConversationId: string | null;
  createdAt: string;
  updatedAt: string;
  cards: LocalDeckCard[];
};

const MAX_CHATS = 40;
const MAX_DECKS = 40;

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // quota or private mode
  }
}

function titleFromMessages(messages: CahierMessage[], empty: string): string {
  const firstUser = messages.find((m) => m.role === "user")?.content.trim();
  if (!firstUser) return empty;
  const oneLine = firstUser.replace(/\s+/g, " ").slice(0, 48);
  return oneLine.length < firstUser.replace(/\s+/g, " ").length
    ? `${oneLine}…`
    : oneLine;
}

function previewOf(messages: CahierMessage[]): string | null {
  const last = messages[messages.length - 1]?.content?.trim();
  return last ? last.slice(0, 120) : null;
}

function makeStore(lang: Lang) {
  const CHATS_KEY = langKey("plume_cahier_chats_v1", lang);
  const DECKS_KEY = langKey("plume_learner_decks_v1", lang);
  const emptyTitle = lang === "ja" ? "New notebook chat" : "New cahier chat";

  function listLocalCahierChats(): CahierChat[] {
    return readJson<CahierChat[]>(CHATS_KEY, []).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
  }

  function getLocalCahierChat(id: string): CahierChat | null {
    return listLocalCahierChats().find((c) => c.id === id) || null;
  }

  function createLocalCahierChat(): CahierChat {
    const now = new Date().toISOString();
    const chat: CahierChat = {
      id: `local-${crypto.randomUUID()}`,
      title: emptyTitle,
      createdAt: now,
      updatedAt: now,
      preview: null,
      messages: [],
    };
    const next = [chat, ...listLocalCahierChats()].slice(0, MAX_CHATS);
    writeJson(CHATS_KEY, next);
    return chat;
  }

  function saveLocalCahierChat(
    id: string,
    messages: CahierMessage[]
  ): CahierChat {
    const now = new Date().toISOString();
    const existing = listLocalCahierChats();
    const found = existing.find((c) => c.id === id);
    const chat: CahierChat = {
      id,
      title: titleFromMessages(messages, emptyTitle),
      createdAt: found?.createdAt || now,
      updatedAt: now,
      preview: previewOf(messages),
      messages,
    };
    const next = [chat, ...existing.filter((c) => c.id !== id)].slice(0, MAX_CHATS);
    writeJson(CHATS_KEY, next);
    return chat;
  }

  function deleteLocalCahierChat(id: string): void {
    writeJson(
      CHATS_KEY,
      listLocalCahierChats().filter((c) => c.id !== id)
    );
  }

  function listLocalDecks(): LocalDeck[] {
    return readJson<LocalDeck[]>(DECKS_KEY, []).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
  }

  function getLocalDeck(id: string): LocalDeck | null {
    return listLocalDecks().find((d) => d.id === id) || null;
  }

  function saveLocalDeck(input: {
    id?: string;
    title: string;
    sourceConversationId?: string | null;
    cards: { front: string; back: string; tags?: string[] }[];
  }): LocalDeck {
    const now = new Date().toISOString();
    const cards: LocalDeckCard[] = input.cards
      .filter((c) => c.front.trim() && c.back.trim())
      .slice(0, 40)
      .map((c) => ({
        id: crypto.randomUUID(),
        front: c.front.trim(),
        back: c.back.trim(),
        tags: c.tags || [],
      }));
    const deck: LocalDeck = {
      id: input.id || `local-${crypto.randomUUID()}`,
      title: input.title.trim() || (lang === "ja" ? "Notebook deck" : "Cahier deck"),
      cardCount: cards.length,
      sourceConversationId: input.sourceConversationId || null,
      createdAt: now,
      updatedAt: now,
      cards,
    };
    const next = [deck, ...listLocalDecks().filter((d) => d.id !== deck.id)].slice(
      0,
      MAX_DECKS
    );
    writeJson(DECKS_KEY, next);
    return deck;
  }

  function deleteLocalDeck(id: string): void {
    writeJson(
      DECKS_KEY,
      listLocalDecks().filter((d) => d.id !== id)
    );
  }

  function replaceLocalDeckId(oldId: string, next: LocalDeck): void {
    const decks = listLocalDecks().filter((d) => d.id !== oldId && d.id !== next.id);
    writeJson(DECKS_KEY, [next, ...decks].slice(0, MAX_DECKS));
  }

  return {
    listLocalCahierChats,
    getLocalCahierChat,
    createLocalCahierChat,
    saveLocalCahierChat,
    deleteLocalCahierChat,
    listLocalDecks,
    getLocalDeck,
    saveLocalDeck,
    deleteLocalDeck,
    replaceLocalDeckId,
  };
}

const stores = new Map<Lang, ReturnType<typeof makeStore>>();

/** On-device notebook chats and decks for one language. */
export function cahierStore(lang: Lang = DEFAULT_LANG) {
  let store = stores.get(lang);
  if (!store) stores.set(lang, (store = makeStore(lang)));
  return store;
}
