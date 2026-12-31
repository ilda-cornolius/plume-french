"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  HoverSaveWords,
  readGlossEnabled,
  writeGlossEnabled,
  readPronunciationEnabled,
  writePronunciationEnabled,
} from "@/components/HoverSaveWords";
import { GlossToolbar } from "@/components/GlossToolbar";
import { AnkiSaveDeckPicker } from "@/components/AnkiSaveDeckPicker";
import { HearFrench } from "@/components/HearFrench";
import { readAnkiSaveDeck } from "@/lib/anki-save-deck";
import {
  deckTitleFromTurns as frDeckTitle,
  localCardsFromTurns as frCards,
  localSuggestions as frSuggestions,
  type CahierCardDraft,
} from "@/lib/cahier-help";
import {
  cahierStore,
  type CahierMessage,
  type LocalDeck,
} from "@/lib/cahier-store";
import { upsertChatLog } from "@/lib/chat-log";
import { JaText, KanaTypingToggle, useKanaInput } from "@/components/JapaneseText";
import { useLanguage } from "@/components/LanguageProvider";
import { isImeComposing, langMeta, quoteIn } from "@/lib/language";
import { fetcherFor } from "@/lib/lang-fetch";
import { hasJapanese } from "@/lib/ja/kana";
import { JA_NOTEBOOK_GREETING, JA_SUGGESTION_GLOSS } from "@/lib/ja/content";
import { jaCardsFromTurns, jaDeckTitle, jaSuggestions } from "@/lib/ja/notebook";

type ConvSummary = {
  id: string;
  title: string;
  updatedAt: string;
  preview: string | null;
};

type DeckSummary = {
  id: string;
  title: string;
  cardCount: number;
  updatedAt: string;
};

const FR_GREETING: CahierMessage = {
  role: "assistant",
  content:
    "Bonjour ! Écris en français, en anglais, ou les deux. Je te montre le français, et tu peux toucher un mot pour le sens et la prononciation.",
};

const JA_GREETING: CahierMessage = { role: "assistant", content: JA_NOTEBOOK_GREETING };

type Store = ReturnType<typeof cahierStore>;

function formatChatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function summariesFromLocal(store: Store): ConvSummary[] {
  return store.listLocalCahierChats().map((c) => ({
    id: c.id,
    title: c.title,
    updatedAt: c.updatedAt,
    preview: c.preview,
  }));
}

function mergeCahierHistory(
  serverItems: ConvSummary[],
  localItems: ConvSummary[]
): ConvSummary[] {
  const byId = new Map<string, ConvSummary>();
  for (const item of serverItems) byId.set(item.id, item);
  for (const item of localItems) {
    const current = byId.get(item.id);
    if (!current || item.updatedAt > current.updatedAt) byId.set(item.id, item);
  }
  return [...byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function deckSummariesFromLocal(store: Store): DeckSummary[] {
  return store.listLocalDecks().map((d) => ({
    id: d.id,
    title: d.title,
    cardCount: d.cardCount,
    updatedAt: d.updatedAt,
  }));
}

export function CahierPractice() {
  const lang = useLanguage();
  const isJa = lang === "ja";
  const langName = langMeta(lang).name;
  const fetch = fetcherFor(lang);
  const kana = useKanaInput(isJa);
  const GREETING = isJa ? JA_GREETING : FR_GREETING;
  const localSuggestions = isJa ? jaSuggestions : frSuggestions;
  const localCardsFromTurns = isJa ? jaCardsFromTurns : frCards;
  const deckTitleFromTurns = isJa ? jaDeckTitle : frDeckTitle;
  const store = cahierStore(lang);
  // Device imports retain IDs so cached records and database rows match.
  const remoteIds = useRef(new Set<string>());
  const deviceOnly = useCallback((id: string) =>
    id.startsWith("local-") && !remoteIds.current.has(id), []);
  const { listLocalCahierChats, getLocalCahierChat, createLocalCahierChat, saveLocalCahierChat, deleteLocalCahierChat, listLocalDecks, getLocalDeck, saveLocalDeck, deleteLocalDeck } = store;

  const [messages, setMessages] = useState<CahierMessage[]>([GREETING]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ankiHint, setAnkiHint] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [history, setHistory] = useState<ConvSummary[]>([]);
  const [decks, setDecks] = useState<DeckSummary[]>([]);
  const [ownerLabel, setOwnerLabel] = useState("This browser");
  const [hydrating, setHydrating] = useState(true);
  const [serverHistory, setServerHistory] = useState(false);
  const [historyNote, setHistoryNote] = useState<string | null>(null);
  const [glossOn, setGlossOn] = useState(true);
  const [pronOn, setPronOn] = useState(true);
  const [suggestions, setSuggestions] = useState<string[]>(() =>
    localSuggestions([])
  );
  const [draftCards, setDraftCards] = useState<CahierCardDraft[]>([]);
  const [deckTitle, setDeckTitle] = useState(isJa ? "ノート deck" : "Cahier deck");
  const [savingDeck, setSavingDeck] = useState(false);
  const [savingAnki, setSavingAnki] = useState(false);
  const [deckNote, setDeckNote] = useState<string | null>(null);
  const [openDeck, setOpenDeck] = useState<LocalDeck | null>(null);
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const scrollerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userActed = useRef(false);

  const canSend = input.trim().length > 0;
  const hasLearnerTurn = messages.some((m) => m.role === "user");

  useEffect(() => {
    setGlossOn(readGlossEnabled(lang));
    setPronOn(readPronunciationEnabled(lang));
  }, [lang]);

  const refreshLocalLists = useCallback(() => {
    setHistory(summariesFromLocal(store));
    setDecks(deckSummariesFromLocal(store));
  }, [store]);

  const refreshServerHistory = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/conversations?kind=cahier", {
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) return false;
      if (data.ownerLabel) setOwnerLabel(data.ownerLabel);
      const serverItems = (data.conversations || []).map(
        (c: ConvSummary) => ({
          id: c.id,
          title: c.title,
          updatedAt: c.updatedAt,
          preview: c.preview,
        })
      );
      for (const c of serverItems) remoteIds.current.add(c.id);
      setHistory(mergeCahierHistory(serverItems, summariesFromLocal(store)));
      return true;
    } catch {
      return false;
    }
  }, [fetch, store]);

  const refreshServerDecks = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/learner-decks", { credentials: "include" });
      const data = await res.json();
      if (!res.ok) return false;
      const serverDecks: DeckSummary[] = (data.decks || []).map(
        (d: DeckSummary) => ({
          id: d.id,
          title: d.title,
          cardCount: d.cardCount,
          updatedAt: d.updatedAt,
        })
      );
      for (const d of serverDecks) remoteIds.current.add(d.id);
      const localOnly = deckSummariesFromLocal(store).filter(
        (d) => deviceOnly(d.id)
      );
      setDecks([...localOnly, ...serverDecks]);
      return true;
    } catch {
      return false;
    }
  }, [deviceOnly, fetch, store]);

  const persistMessages = useCallback(
    async (id: string, msgs: CahierMessage[]) => {
      const saved = saveLocalCahierChat(id, msgs);
      upsertChatLog({
        id,
        source: "cahier",
        title: saved.title,
        createdAt: saved.createdAt,
        updatedAt: saved.updatedAt,
        messages: msgs.map((m) => ({
          role: m.role,
          content: m.content,
          original: m.original,
          intent: m.intent,
        })),
      }, lang);
      if (deviceOnly(id)) {
        refreshLocalLists();
        return;
      }
      try {
        const res = await fetch(`/api/conversations/${id}`, {
          method: "PUT",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: msgs.map((m) => ({
              role: m.role,
              content: m.content,
              meta:
                m.original || m.intent
                  ? { original: m.original || null, intent: m.intent || null }
                  : null,
            })),
          }),
        });
        if (res.ok) {
          const listed = await refreshServerHistory();
          if (!listed) refreshLocalLists();
        } else {
          refreshLocalLists();
        }
      } catch {
        refreshLocalLists();
      }
    },
    [deviceOnly, fetch, lang, saveLocalCahierChat, refreshLocalLists, refreshServerHistory]
  );

  const schedulePersist = useCallback(
    (id: string, msgs: CahierMessage[]) => {
      if (persistTimer.current) clearTimeout(persistTimer.current);
      persistTimer.current = setTimeout(() => {
        void persistMessages(id, msgs);
      }, 350);
    },
    [persistMessages]
  );

  const ensureConversation = useCallback(async (): Promise<string> => {
    if (conversationId) return conversationId;
    try {
      const res = await fetch("/api/conversations", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "cahier" }),
      });
      const data = await res.json();
      if (res.ok && data.conversation?.id) {
        const id = data.conversation.id as string;
        setConversationId(id);
        setServerHistory(true);
        return id;
      }
    } catch {
      // fall through to device history
    }
    const local = createLocalCahierChat();
    setConversationId(local.id);
    refreshLocalLists();
    return local.id;
  }, [conversationId, createLocalCahierChat, fetch, refreshLocalLists]);

  const refreshAssist = useCallback(async (turns: CahierMessage[]) => {
    setSuggestions(localSuggestions(turns));
    setDraftCards(localCardsFromTurns(turns));
    setDeckTitle(deckTitleFromTurns(turns));
    try {
      const res = await fetch("/api/cahier/assist", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: turns.map((m) => ({
            role: m.role,
            content: m.content,
            original: m.original,
            intent: m.intent,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) return;
      if (Array.isArray(data.suggestions) && data.suggestions.length) {
        setSuggestions(data.suggestions);
      }
      if (Array.isArray(data.cards) && data.cards.length) {
        setDraftCards(data.cards);
      }
      if (typeof data.title === "string" && data.title.trim()) {
        setDeckTitle(data.title);
      }
    } catch {
      // keep local suggestions and cards
    }
  }, [fetch, localSuggestions, localCardsFromTurns, deckTitleFromTurns]);

  useEffect(() => {
    let cancelled = false;
    const safety = setTimeout(() => setHydrating(false), 2500);

    (async () => {
      setHydrating(true);
      const localChats = summariesFromLocal(store);
      setDecks(deckSummariesFromLocal(store));
      try {
        const listed = await refreshServerHistory();
        if (cancelled) return;
        if (listed) {
          setServerHistory(true);
          setHistoryNote(null);
          const res = await fetch("/api/conversations?kind=cahier", {
            credentials: "include",
          });
          const data = await res.json();
          const items = mergeCahierHistory(
            data.conversations || [],
            summariesFromLocal(store)
          );
          const latest = items.find((item) => item.preview) || items[0];
          if (latest) {
            const local = getLocalCahierChat(latest.id);
            if (deviceOnly(latest.id) && local && !userActed.current) {
              setConversationId(local.id);
              const next = local.messages.length ? local.messages : [GREETING];
              setMessages(next);
              void refreshAssist(next);
            } else {
              const detailRes = await fetch(`/api/conversations/${latest.id}`, {
                credentials: "include",
              });
              const detail = await detailRes.json();
              if (cancelled) return;
              const conv = detail.conversation;
              const restored: CahierMessage[] = (conv?.messages || [])
                .filter(
                  (m: { role: string }) =>
                    m.role === "user" || m.role === "assistant"
                )
                .map(
                  (m: {
                    role: "user" | "assistant";
                    content: string;
                    meta?: { original?: string | null; intent?: string | null } | null;
                  }) => ({
                    role: m.role,
                    content: m.content,
                    original: m.meta?.original || undefined,
                    intent: m.meta?.intent || undefined,
                  })
                );
              const localNewer =
                local && local.messages.length > restored.length ? local.messages : null;
              if (!userActed.current) {
                setConversationId(latest.id);
                const next = localNewer?.length
                  ? localNewer
                  : restored.length
                    ? restored
                    : [GREETING];
                setMessages(next);
                void refreshAssist(next);
              }
            }
          }
          await refreshServerDecks();
        } else {
          setServerHistory(false);
          setHistory(localChats);
          setHistoryNote(
            "Chats and decks stay on this device. Server history needs a database on the live site."
          );
          if (localChats[0] && !userActed.current) {
            const chat = getLocalCahierChat(localChats[0].id);
            if (chat) {
              setConversationId(chat.id);
              const next = chat.messages.length ? chat.messages : [GREETING];
              setMessages(next);
              void refreshAssist(next);
            }
          }
        }
      } catch {
        if (cancelled) return;
        setServerHistory(false);
        setHistory(localChats);
        setHistoryNote(
          "Chats and decks stay on this device. Server history needs a database on the live site."
        );
      } finally {
        if (!cancelled) setHydrating(false);
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(safety);
      setHydrating(false);
    };
    // Restore once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const frame = requestAnimationFrame(() => {
      if (messages.length <= 1 && !pending) {
        el.scrollTop = 0;
        return;
      }
      el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [messages, pending]);

  async function startNewChat() {
    userActed.current = true;
    setMessages([GREETING]);
    setAnkiHint(null);
    setError(null);
    setDeckNote(null);
    setDraftCards([]);
    setSuggestions(localSuggestions([]));
    setOpenDeck(null);
    try {
      const res = await fetch("/api/conversations", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "cahier" }),
      });
      const data = await res.json();
      const id = data.conversation?.id as string | undefined;
      if (res.ok && id) {
        setConversationId(id);
        setServerHistory(true);
        await persistMessages(id, [GREETING]);
        return;
      }
    } catch {
      // device fallback
    }
    const local = createLocalCahierChat();
    setConversationId(local.id);
    saveLocalCahierChat(local.id, [GREETING]);
    refreshLocalLists();
  }

  async function openConversation(id: string) {
    userActed.current = true;
    setOpenDeck(null);
    setAnkiHint(null);
    setError(null);
    if (deviceOnly(id) || !serverHistory) {
      const chat = getLocalCahierChat(id);
      if (!chat) {
        setError("That chat could not be opened.");
        return;
      }
      setConversationId(chat.id);
      const next = chat.messages.length ? chat.messages : [GREETING];
      setMessages(next);
      void refreshAssist(next);
      return;
    }
    try {
      const res = await fetch(`/api/conversations/${id}`, {
        credentials: "include",
      });
      const data = await res.json();
      const conv = data.conversation;
      if (!conv) {
        const local = getLocalCahierChat(id);
        if (local) {
          setConversationId(local.id);
          setMessages(local.messages.length ? local.messages : [GREETING]);
          return;
        }
        setError("That chat could not be opened. Try another one.");
        return;
      }
      setConversationId(conv.id);
      const restored: CahierMessage[] = (conv.messages || [])
        .filter(
          (m: { role: string }) => m.role === "user" || m.role === "assistant"
        )
        .map(
          (m: {
            role: "user" | "assistant";
            content: string;
            meta?: { original?: string | null; intent?: string | null } | null;
          }) => ({
            role: m.role,
            content: m.content,
            original: m.meta?.original || undefined,
            intent: m.meta?.intent || undefined,
          })
        );
      const next = restored.length ? restored : [GREETING];
      setMessages(next);
      void refreshAssist(next);
    } catch {
      const local = getLocalCahierChat(id);
      if (local) {
        setConversationId(local.id);
        setMessages(local.messages.length ? local.messages : [GREETING]);
        return;
      }
      setError("That chat could not be opened. Try again.");
    }
  }

  async function removeConversation(id: string) {
    deleteLocalCahierChat(id);
    if (!deviceOnly(id) && serverHistory) {
      try {
        await fetch(`/api/conversations/${id}`, {
          method: "DELETE",
          credentials: "include",
        });
      } catch {
        // local copy already removed
      }
    }
    if (conversationId === id) {
      await startNewChat();
    } else if (serverHistory) {
      const listed = await refreshServerHistory();
      if (!listed) refreshLocalLists();
    } else {
      refreshLocalLists();
    }
  }

  async function send(text?: string) {
    const typed = (text ?? kana.finish(input)).trim();
    if (!typed || pending) return;
    userActed.current = true;
    setInput("");
    setPending(true);
    setError(null);
    setDeckNote(null);

    let french = typed;
    let intent = "";
    try {
      const rewriteRes = await fetch("/api/correct", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: typed }),
      });
      if (rewriteRes.ok) {
        const rewrite = await rewriteRes.json();
        if (typeof rewrite.corrected === "string" && rewrite.corrected.trim()) {
          french = rewrite.corrected.trim();
        }
        if (typeof rewrite.intent === "string") intent = rewrite.intent.trim();
        if (isJa && !hasJapanese(french)) {
          setDeckNote("The built-in translator couldn't turn that into Japanese, so it has no cards yet. Try a simpler sentence.");
        }
      }
    } catch {
      french = typed;
    }

    const userMsg: CahierMessage = {
      role: "user",
      content: french,
      original: typed,
      intent: intent || undefined,
    };
    const next = [...messages, userMsg];
    setMessages(next);

    let id = conversationId;
    try {
      id = await ensureConversation();
      schedulePersist(id, next);
    } catch {
      // keep chatting
    }

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: next.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Lune could not reply just now.");
      }
      const withReply: CahierMessage[] = [
        ...next,
        { role: "assistant", content: data.reply || "…" },
      ];
      setMessages(withReply);
      if (id) schedulePersist(id, withReply);
      void refreshAssist(withReply);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "The message did not send. Check your connection and retry."
      );
      if (id) schedulePersist(id, next);
      void refreshAssist(next);
    } finally {
      setPending(false);
      inputRef.current?.focus({ preventScroll: true });
    }
  }

  async function cardsForSave(): Promise<CahierCardDraft[]> {
    if (draftCards.length) return draftCards;
    const local = localCardsFromTurns(messages);
    setDraftCards(local);
    return local;
  }

  async function saveDeckInApp() {
    if (!hasLearnerTurn) {
      setDeckNote("Write a message first, then build a deck.");
      return;
    }
    setSavingDeck(true);
    setDeckNote(null);
    try {
      const cards = await cardsForSave();
      if (!cards.length) {
        setDeckNote("No useful words or phrases yet.");
        return;
      }
      const title = deckTitle || deckTitleFromTurns(messages);
      const local = saveLocalDeck({
        title,
        sourceConversationId: conversationId,
        cards,
      });
      refreshLocalLists();
      let savedOnServer = false;
      try {
        const res = await fetch("/api/learner-decks", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            sourceConversationId: conversationId && deviceOnly(conversationId)
              ? null
              : conversationId,
            cards,
          }),
        });
        const data = await res.json();
        if (res.ok && data.deck) {
          savedOnServer = true;
          setServerHistory(true);
          deleteLocalDeck(local.id);
          saveLocalDeck({
            id: data.deck.id,
            title: data.deck.title,
            sourceConversationId: data.deck.sourceConversationId,
            cards: data.deck.cards,
          });
          await refreshServerDecks();
          setOpenDeck({
            id: data.deck.id,
            title: data.deck.title,
            cardCount: data.deck.cardCount,
            sourceConversationId: data.deck.sourceConversationId,
            createdAt: data.deck.createdAt,
            updatedAt: data.deck.updatedAt,
            cards: data.deck.cards,
          });
        }
      } catch {
        savedOnServer = false;
      }
      setDeckNote(
        savedOnServer
          ? `Saved ${cards.length} card(s) in Lune as ${quoteIn(title, lang)}.`
          : `Saved ${cards.length} card(s) on this device as ${quoteIn(title, lang)}. Server deck storage needs a database on the live site.`
      );
      if (!savedOnServer) setOpenDeck(local);
    } catch {
      setDeckNote("The deck could not be saved. Try again.");
    } finally {
      setSavingDeck(false);
    }
  }

  async function saveDeckToAnki() {
    if (!hasLearnerTurn) {
      setDeckNote("Write a message first, then save to Anki.");
      return;
    }
    setSavingAnki(true);
    setDeckNote(null);
    try {
      const cards = (await cardsForSave()).slice(0, 40);
      const res = await fetch("/api/anki/add-notes", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deckName: readAnkiSaveDeck(lang),
          cards: cards.map((c) => ({
            front: c.front,
            back: c.back,
            tags: c.tags,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDeckNote(
          data.needsConnect
            ? "Connect AnkiWeb on the Anki page first, then save again. The deck can still be saved in Lune."
            : data.error || "Anki upload failed"
        );
        return;
      }
      setDeckNote(data.message || `Saved ${data.added} card(s) to AnkiWeb.`);
    } catch {
      setDeckNote("Could not reach Anki upload.");
    } finally {
      setSavingAnki(false);
    }
  }

  async function openSavedDeck(id: string) {
    setFlipped({});
    if (deviceOnly(id) || !serverHistory) {
      setOpenDeck(getLocalDeck(id));
      return;
    }
    try {
      const res = await fetch(`/api/learner-decks/${id}`, {
        credentials: "include",
      });
      const data = await res.json();
      if (res.ok && data.deck) {
        setOpenDeck({
          id: data.deck.id,
          title: data.deck.title,
          cardCount: data.deck.cardCount,
          sourceConversationId: data.deck.sourceConversationId,
          createdAt: data.deck.createdAt,
          updatedAt: data.deck.updatedAt,
          cards: data.deck.cards,
        });
        return;
      }
    } catch {
      // local fallback
    }
    setOpenDeck(getLocalDeck(id));
  }

  async function removeDeck(id: string) {
    deleteLocalDeck(id);
    if (!deviceOnly(id) && serverHistory) {
      try {
        await fetch(`/api/learner-decks/${id}`, {
          method: "DELETE",
          credentials: "include",
        });
      } catch {
        // ignore
      }
    }
    if (openDeck?.id === id) setOpenDeck(null);
    if (serverHistory) {
      const listed = await refreshServerDecks();
      if (!listed) refreshLocalLists();
    } else {
      refreshLocalLists();
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-6xl min-w-0 flex-col px-3 pb-[max(4rem,env(safe-area-inset-bottom))] pt-1 sm:px-6 sm:pt-3 lg:px-8">
      <div className="mb-3 max-w-3xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-citrus">
          Notebook
        </p>
        <h1 className="brand-display text-2xl font-extrabold text-paper sm:text-4xl">
          {isJa ? "ノート" : "Cahier"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-mist sm:text-base">
          {isJa ? "Write Japanese, romaji, English or a mix. Lune shows the Japanese," : "Write mixed French and English. Lune shows the French,"} keeps this
          conversation, suggests what to say next, and can build a deck from the
          useful words. Saved for{" "}
          <span className="text-paper">{ownerLabel}</span>
          {hydrating ? " · restoring…" : ""}.
        </p>
        {historyNote && (
          <p className="mt-2 text-xs text-mist/80" role="status">
            {historyNote}
          </p>
        )}
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-4">
        <aside className="panel-interactive flex min-w-0 flex-col gap-3 rounded-2xl p-3 lg:max-h-[78vh] lg:overflow-hidden">
          <button
            type="button"
            onClick={() => void startNewChat()}
            className="min-h-11 w-full shrink-0 rounded-full bg-citrus px-3 py-2.5 text-sm font-semibold text-ink hover:bg-citrus-dim"
          >
            New chat
          </button>
          <div className="lg:shrink-0">
            <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-wide text-mist/50">
              Past chats
            </p>
            <ul className="flex gap-2 overflow-x-auto pb-1 lg:max-h-48 lg:flex-col lg:space-y-1 lg:gap-0 lg:overflow-y-auto lg:pb-0">
              {history.map((c) => (
                <li key={c.id} className="group relative w-[11.5rem] shrink-0 lg:w-auto">
                  <button
                    type="button"
                    onClick={() => void openConversation(c.id)}
                    className={`min-h-11 w-full rounded-xl px-3 py-2 text-left text-sm transition ${
                      c.id === conversationId
                        ? "bg-citrus/15 text-paper"
                        : "text-mist hover:bg-ink/40 hover:text-paper"
                    }`}
                  >
                    <span className="line-clamp-1 font-medium lg:line-clamp-2">
                      {c.title}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-mist/60">
                      {formatChatDate(c.updatedAt)}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete chat ${c.title}`}
                    onClick={() => void removeConversation(c.id)}
                    className="absolute right-1 top-1 min-h-8 min-w-8 rounded px-1.5 text-xs text-mist/50 hover:text-ember"
                  >
                    ×
                  </button>
                </li>
              ))}
              {!history.length && (
                <li className="px-2 py-3 text-xs text-mist/50">No past chats yet.</li>
              )}
            </ul>
          </div>
          <div className="lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
            <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-wide text-mist/50">
              Saved decks
            </p>
            <ul className="flex gap-2 overflow-x-auto pb-1 lg:min-h-0 lg:flex-1 lg:flex-col lg:gap-1 lg:overflow-y-auto">
              {decks.map((d) => (
                <li key={d.id} className="group relative w-[11.5rem] shrink-0 lg:w-auto">
                  <button
                    type="button"
                    onClick={() => void openSavedDeck(d.id)}
                    className={`min-h-11 w-full rounded-xl px-3 py-2 text-left text-sm ${
                      openDeck?.id === d.id
                        ? "bg-citrus/15 text-paper"
                        : "text-mist hover:bg-ink/40 hover:text-paper"
                    }`}
                  >
                    <span className="line-clamp-2 font-medium">{d.title}</span>
                    <span className="mt-0.5 block text-[11px] text-mist/60">
                      {d.cardCount} card{d.cardCount === 1 ? "" : "s"}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete deck ${d.title}`}
                    onClick={() => void removeDeck(d.id)}
                    className="absolute right-1 top-1 min-h-8 min-w-8 rounded px-1.5 text-xs text-mist/50 hover:text-ember"
                  >
                    ×
                  </button>
                </li>
              ))}
              {!decks.length && (
                <li className="px-2 py-2 text-xs text-mist/50">No decks yet.</li>
              )}
            </ul>
          </div>
        </aside>

        <div className="min-w-0 space-y-3">
          <div className="panel-chat relative z-10 flex min-h-[420px] flex-col overflow-hidden rounded-2xl p-3 sm:min-h-[520px] sm:p-4">
            <GlossToolbar
              className="mb-2 shrink-0 border-b border-[var(--line)] pb-2"
              glossOn={glossOn}
              pronOn={pronOn}
              glossOnLabel="Translation: On"
              glossOffLabel="Translation: Off"
              pronOnLabel="Pronunciation: On"
              pronOffLabel="Pronunciation: Off"
              hint={isJa ? undefined : "Tap or hover a word to hear it, see the meaning, and save. The card stays in front."}
              hintClassName="hidden sm:block"
              onGlossChange={(on) => {
                setGlossOn(on);
                writeGlossEnabled(on, lang);
              }}
              onPronChange={(on) => {
                setPronOn(on);
                writePronunciationEnabled(on, lang);
              }}
            />

            <div
              ref={scrollerRef}
              className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-0.5 py-3"
              data-testid="cahier-scroll"
            >
              {messages.map((m, i) => (
                <div key={`${i}-${m.role}`} className="space-y-1">
                  <div
                    className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-2xl px-4 py-3 text-base leading-relaxed sm:max-w-[85%] sm:text-lg ${
                        m.role === "user"
                          ? "bg-citrus text-ink"
                          : "border border-[var(--line)] bg-ink/50 text-paper"
                      }`}
                    >
                      <HoverSaveWords
                        text={m.content}
                        glossEnabled={glossOn}
                        pronunciationEnabled={pronOn}
                        tone={m.role === "user" ? "on-light" : "on-dark"}
                        onSaved={(_w, msg) => setAnkiHint(msg)}
                        onError={(msg) => setAnkiHint(msg)}
                      />
                      {!isJa && (<div className="mt-2">
                        <HearFrench
                          text={m.content}
                          label={
                            m.role === "assistant" ? "Hear reply" : "Hear sentence"
                          }
                          compact
                          tone={m.role === "user" ? "on-light" : "on-dark"}
                        />
                      </div>)}
                    </div>
                  </div>
                  {m.role === "user" &&
                    m.original &&
                    m.original.trim() !== m.content.trim() && (
                      <p className="pr-1 text-right text-[11px] text-mist/60">
                        You wrote: {m.original}
                      </p>
                    )}
                </div>
              ))}
              {pending && (
                <p className="text-sm text-mist/80" role="status">
                  Lune is writing the {langName}…
                </p>
              )}
            </div>

            {suggestions.length > 0 && (
              <div className="mt-2 shrink-0">
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-mist/50">
                  Talk about next
                </p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {suggestions.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void send(prompt)}
                      disabled={pending}
                      className="shrink-0 whitespace-nowrap rounded-full border border-[var(--line)] px-3 py-1.5 text-xs text-mist transition hover:border-citrus/40 hover:text-paper disabled:opacity-40"
                    >
                      {prompt}
                      {isJa && JA_SUGGESTION_GLOSS[prompt] && (
                        <span className="block text-left text-[10px] text-mist/60">{JA_SUGGESTION_GLOSS[prompt]}</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form
              className="relative z-50 mt-2 flex shrink-0 flex-row items-end gap-2 border-t border-[var(--line)] bg-[#0c2430] pt-2 sm:pt-3"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <textarea
                ref={inputRef}
                id="plume-cahier-input"
                name="message"
                rows={2}
                inputMode="text"
                autoComplete="off"
                spellCheck={!isJa}
                lang={isJa ? "ja" : undefined}
                enterKeyHint="send"
                value={input}
                onChange={(e) => setInput(kana.convert(e))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !isImeComposing(e)) {
                    e.preventDefault();
                    void send();
                  }
                }}
                placeholder={isJa ? "日本語, romaji, English or a mix…" : "Écris en français, English, or both…"}
                className="pointer-events-auto relative z-50 min-h-[2.75rem] w-full min-w-0 flex-1 resize-none touch-manipulation select-text rounded-[1.75rem] border border-[var(--line)] bg-[#f4fafb] px-4 py-2.5 text-base leading-snug text-black outline-none placeholder:text-black/40 focus:border-citrus/50 sm:px-5 sm:text-lg"
                style={{ WebkitUserSelect: "text", userSelect: "text" }}
              />
              <button
                type="submit"
                disabled={!canSend || pending}
                className="relative z-50 min-h-11 shrink-0 touch-manipulation rounded-full bg-citrus px-4 py-2.5 text-sm font-semibold text-ink hover:bg-citrus-dim disabled:opacity-40 sm:px-6 sm:text-base"
              >
                {isJa ? "送信" : "Envoyer"}
              </button>
            </form>
            {isJa && <KanaTypingToggle compact className="mt-2" />}
            {error && (
              <p className="mt-2 text-xs text-ember" role="alert">
                {error}
              </p>
            )}
            {ankiHint && (
              <p className="mt-2 text-xs text-citrus" role="status">
                {ankiHint}
              </p>
            )}
          </div>

          <div className="panel-interactive rounded-2xl p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mist">
                  Conversation deck
                </p>
                <p className="mt-1 text-sm text-mist">
                  Build a new deck from the useful words and phrases in this chat.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void saveDeckInApp()}
                  disabled={savingDeck || pending}
                  className="min-h-11 rounded-full bg-citrus px-4 py-2 text-sm font-semibold text-ink hover:bg-citrus-dim disabled:opacity-40"
                >
                  {savingDeck ? "Saving…" : "Save deck in Lune"}
                </button>
                <button
                  type="button"
                  onClick={() => void saveDeckToAnki()}
                  disabled={savingAnki || pending}
                  className="min-h-11 rounded-full border border-citrus/40 bg-citrus/10 px-4 py-2 text-sm font-semibold text-citrus hover:bg-citrus/20 disabled:opacity-40"
                >
                  {savingAnki ? "Uploading…" : "Save deck to AnkiWeb"}
                </button>
              </div>
            </div>
            <AnkiSaveDeckPicker className="mt-3" />
            {draftCards.length > 0 && (
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {draftCards.slice(0, 8).map((card) => (
                  <li
                    key={`${card.front}-${card.back}`}
                    className="rounded-xl border border-[var(--line)] px-3 py-2"
                  >
                    <p className="text-sm font-semibold text-paper">
                      <HoverSaveWords
                        text={card.front}
                        glossEnabled={glossOn}
                        pronunciationEnabled={pronOn}
                        onSaved={(_w, msg) => setAnkiHint(msg)}
                        onError={(msg) => setAnkiHint(msg)}
                      />
                    </p>
                    <p className={`mt-1 text-xs text-mist ${isJa ? "whitespace-pre-line" : ""}`}>{card.back}</p>
                    {!isJa && (<div className="mt-2">
                      <HearFrench text={card.front} label="Hear" compact />
                    </div>)}
                  </li>
                ))}
              </ul>
            )}
            {deckNote && (
              <p className="mt-3 text-sm text-mist" role="status">
                {deckNote}
              </p>
            )}
          </div>

          {openDeck && (
            <div className="panel-interactive rounded-2xl p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="brand-display text-lg font-bold text-paper">
                  {openDeck.title}
                </h2>
                <button
                  type="button"
                  onClick={() => setOpenDeck(null)}
                  className="rounded-full px-3 py-1 text-xs text-mist hover:text-paper"
                >
                  Close
                </button>
              </div>
              <ul className="grid gap-2 sm:grid-cols-2">
                {openDeck.cards.map((card) => {
                  const showBack = Boolean(flipped[card.id]);
                  return (
                    <li key={card.id} className="space-y-2">
                      <button
                        type="button"
                        onClick={() =>
                          setFlipped((prev) => ({
                            ...prev,
                            [card.id]: !prev[card.id],
                          }))
                        }
                        className="min-h-24 w-full rounded-xl border border-[var(--line)] bg-ink/40 px-3 py-3 text-left"
                      >
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-mist/50">
                          {showBack ? "English" : langName}
                        </p>
                        <p className={`mt-1 text-paper ${isJa ? (showBack ? "whitespace-pre-line text-sm" : "text-lg") : "text-sm"}`}>
                          {showBack ? card.back : isJa ? <JaText text={card.front} /> : card.front}
                        </p>
                      </button>
                      {!isJa && !showBack && (
                        <HearFrench text={card.front} label="Hear" compact />
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
