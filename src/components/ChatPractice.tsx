"use client";

import Link from "next/link";
import { useLanguage } from "@/components/LanguageProvider";
import { KanaTypingToggle, useKanaInput } from "@/components/JapaneseText";
import { isImeComposing, type Lang } from "@/lib/language";
import { historyFetcherFor, historyFellBackToDevice } from "@/lib/lang-fetch";
import { DEVICE_HISTORY_NOTE } from "@/lib/conversation-device";
import { lessonsFromIssues } from "@/lib/word-tips";
import { JA_CHAT_GREETING, JA_CHAT_STARTERS, JA_STARTER_GLOSS } from "@/lib/ja/content";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  HoverSaveWords,
  readGlossEnabled,
  writeGlossEnabled,
  readPronunciationEnabled,
  writePronunciationEnabled,
} from "@/components/HoverSaveWords";
import { GlossToolbar } from "@/components/GlossToolbar";
import {
  deleteChatLog,
  getChatLog,
  listChatLogsBySource,
  upsertChatLog,
} from "@/lib/chat-log";
import { HearFrench } from "@/components/HearFrench";

type Correction = {
  original: string;
  suggested: string;
  explanation: string;
};

type Msg = {
  role: "user" | "assistant";
  content: string;
  correction?: Correction | null;
};

type ConvSummary = {
  id: string;
  title: string;
  updatedAt: string;
  preview: string | null;
};

const FR_GREETING: Msg = {
  role: "assistant",
  content:
    "Bonjour ! Je suis Lune. On peut parler en français — même si tu mélanges un peu d'anglais. Comment ça va ?",
};

const JA_GREETING: Msg = { role: "assistant", content: JA_CHAT_GREETING };

const STARTERS = [
  "Bonjour, ça va ?",
  "Je veux aller au magasin demain.",
  "Qu'est-ce que tu aimes manger ?",
  "Je ne comprends pas.",
];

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

function engineCopy(opts: {
  provider: string;
  hostReady: boolean;
  signedIn: boolean;
  googleConfigured: boolean;
}): { title: string; detail: string } {
  const usingGemini =
    opts.provider === "gemini" ||
    opts.provider === "groq" ||
    opts.provider === "openai";
  if (usingGemini) {
    const name =
      opts.provider === "gemini"
        ? "Gemini"
        : opts.provider === "groq"
          ? "Groq"
          : "OpenAI";
    return {
      title: `${name} conversation`,
      detail:
        "You are signed in, so Lune can answer freely with the AI model.",
    };
  }
  if (opts.hostReady && !opts.signedIn) {
    return {
      title: "On-device replies",
      detail: opts.googleConfigured
        ? "Sign in with Google to use Gemini. On-device replies still follow what you write, with optional corrections."
        : "Gemini is available after sign-in. On-device replies still follow what you write.",
    };
  }
  return {
    title: "On-device replies",
    detail:
      "Lune is answering on this device. Replies still follow your last message. Sign in when Gemini is available for freer conversation.",
  };
}

function parlerTitle(msgs: Msg[]): string {
  const firstUser = msgs.find((m) => m.role === "user")?.content.trim();
  if (!firstUser) return "New chat";
  const oneLine = firstUser.replace(/\s+/g, " ").slice(0, 48);
  return oneLine.length < firstUser.replace(/\s+/g, " ").length
    ? `${oneLine}…`
    : oneLine;
}

function saveParlerLog(id: string, msgs: Msg[], lang: Lang): void {
  upsertChatLog({
    id,
    source: "parler",
    title: parlerTitle(msgs),
    messages: msgs.map((m) => ({
      role: m.role,
      content: m.content,
      correction: m.correction || null,
    })),
  }, lang);
}

function parlerHistoryFromDevice(lang: Lang): ConvSummary[] {
  return listChatLogsBySource("parler", lang)
    .filter((c) => c.messages.some((m) => m.role === "user"))
    .map((c) => ({
      id: c.id,
      title: c.title,
      updatedAt: c.updatedAt,
      preview: c.preview,
    }));
}

function chatErrorMessage(status: number, fallback?: string): string {
  if (status === 429) {
    return "Too many messages just now. Wait a bit, then try again.";
  }
  if (status === 400) {
    return fallback || "That message could not be sent. Try a shorter sentence.";
  }
  if (status === 401) {
    return "Sign in to use Gemini, or keep chatting with on-device replies.";
  }
  if (status >= 500) {
    return fallback || "Lune could not reply just now. Please try again.";
  }
  return fallback || "The message did not send. Check your connection and retry.";
}

export function ChatPractice() {
  const lang = useLanguage();
  const isJa = lang === "ja";
  const fetch = historyFetcherFor(lang);
  const GREETING = isJa ? JA_GREETING : FR_GREETING;
  const kana = useKanaInput(isJa);
  const [messages, setMessages] = useState<Msg[]>([GREETING]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [provider, setProvider] = useState<string>("local");
  const [hostReady, setHostReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailed, setLastFailed] = useState<string | null>(null);
  const [ankiHint, setAnkiHint] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [history, setHistory] = useState<ConvSummary[]>([]);
  const [ownerLabel, setOwnerLabel] = useState<string>("This browser");
  const [hydrating, setHydrating] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [glossOn, setGlossOn] = useState(true);
  const [pronOn, setPronOn] = useState(true);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const persistChain = useRef(Promise.resolve());
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const canSend = input.trim().length > 0;
  const engine = engineCopy({
    provider,
    hostReady,
    signedIn,
    googleConfigured,
  });

  useEffect(() => {
    setGlossOn(readGlossEnabled(lang));
    setPronOn(readPronunciationEnabled(lang));
  }, [lang]);

  const refreshHistory = useCallback(async () => {
    try {
      const res = await fetch("/api/conversations?kind=chat", {
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        setHistory(parlerHistoryFromDevice(lang));
        setHistoryError(
          "Chats stay on this device. Server history needs a database on the live site."
        );
        return;
      }
      setHistoryError(
        data.store === "device" || historyFellBackToDevice(lang)
          ? data.note || DEVICE_HISTORY_NOTE
          : null
      );
      if (data.ownerLabel) setOwnerLabel(data.ownerLabel);
      setHistory(
        (data.conversations || []).map(
          (c: {
            id: string;
            title: string;
            updatedAt: string;
            preview: string | null;
          }) => ({
            id: c.id,
            title: c.title,
            updatedAt: c.updatedAt,
            preview: c.preview,
          })
        )
      );
    } catch {
      setHistory(parlerHistoryFromDevice(lang));
      setHistoryError(
        "Chats stay on this device. Server history needs a database on the live site."
      );
    }
  }, [fetch, lang]);

  const persistMessages = useCallback(
    (id: string, msgs?: Msg[]) => {
      const run = async () => {
        const snapshot = msgs ?? messagesRef.current;
        saveParlerLog(id, snapshot, lang);
        try {
          const res = await fetch(`/api/conversations/${id}`, {
            method: "PUT",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              messages: snapshot.map((m) => ({
                role: m.role,
                content: m.content,
                meta: m.correction ? { correction: m.correction } : null,
              })),
            }),
          });
          if (res.ok) void refreshHistory();
          else {
            setHistory(parlerHistoryFromDevice(lang));
            setHistoryError(
              "This chat could not be saved on the server. It is kept on this device."
            );
          }
        } catch {
          setHistory(parlerHistoryFromDevice(lang));
          setHistoryError(DEVICE_HISTORY_NOTE);
        }
      };
      persistChain.current = persistChain.current.then(run, run);
      return persistChain.current;
    },
    [fetch, lang, refreshHistory]
  );

  const schedulePersist = useCallback(
    (id: string, msgs: Msg[]) => {
      messagesRef.current = msgs;
      if (persistTimer.current) clearTimeout(persistTimer.current);
      persistTimer.current = setTimeout(() => {
        void persistMessages(id);
      }, 400);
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
        body: JSON.stringify({ kind: "chat" }),
      });
      const data = await res.json();
      const id = data.conversation?.id as string | undefined;
      if (res.ok && id) {
        setConversationId(id);
        return id;
      }
    } catch {
      // device fallback
    }
    const localId = `local-${crypto.randomUUID()}`;
    setConversationId(localId);
    setHistoryError(
      "Chats stay on this device. Server history needs a database on the live site."
    );
    return localId;
  }, [conversationId, fetch]);

  useEffect(() => {
    Promise.all([
      fetch("/api/chat", { credentials: "include" }).then((r) => r.json()),
      fetch("/api/auth/status", { credentials: "include" }).then((r) => r.json()),
    ])
      .then(([chat, auth]) => {
        const ready = Boolean(chat.configured);
        const signed = Boolean(auth.signedIn);
        setHostReady(ready);
        setSignedIn(signed);
        setGoogleConfigured(Boolean(auth.googleConfigured));
        setProvider(ready && signed ? chat.active || "gemini" : "local");
      })
      .catch(() => {
        setProvider("local");
        setHostReady(false);
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const safety = setTimeout(() => setHydrating(false), 2500);

    (async () => {
      setHydrating(true);
      try {
        const listRes = await fetch("/api/conversations?kind=chat", {
          credentials: "include",
        });
        const listData = await listRes.json();
        if (cancelled) return;
        if (!listRes.ok) {
          const localItems = parlerHistoryFromDevice(lang);
          setHistory(localItems);
          setHistoryError(
            "Chats stay on this device. Server history needs a database on the live site."
          );
          if (localItems[0]) {
            const chat = getChatLog(localItems[0].id, lang);
            if (chat) {
              setConversationId(chat.id);
              const restored: Msg[] = chat.messages.map((m) => ({
                role: m.role,
                content: m.content,
                correction: m.correction || null,
              }));
              setMessages(restored.length ? restored : [GREETING]);
            }
          }
          return;
        } else {
          setHistoryError(
            listData.store === "device" || historyFellBackToDevice(lang)
              ? listData.note || DEVICE_HISTORY_NOTE
              : null
          );
        }
        if (listData.ownerLabel) setOwnerLabel(listData.ownerLabel);
        const items: ConvSummary[] = (listData.conversations || []).map(
          (c: ConvSummary) => c
        );
        setHistory(items);

        const latestChat = items.find((item) => item.preview) || items[0];
        if (latestChat) {
          const detailRes = await fetch(`/api/conversations/${latestChat.id}`, {
            credentials: "include",
          });
          const detail = await detailRes.json();
          if (cancelled) return;
          const conv = detail.conversation;
          if (conv?.id) {
            setConversationId(conv.id);
            const restored: Msg[] = (conv.messages || [])
              .filter(
                (m: { role: string }) =>
                  m.role === "user" || m.role === "assistant"
              )
              .map(
                (m: {
                  role: "user" | "assistant";
                  content: string;
                  meta?: { correction?: Correction } | null;
                }) => ({
                  role: m.role,
                  content: m.content,
                  correction: m.meta?.correction || null,
                })
              );
            setMessages(restored.length ? restored : [GREETING]);
          }
        } else if (listRes.ok) {
          const createRes = await fetch("/api/conversations", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ kind: "chat" }),
          });
          const created = await createRes.json();
          if (cancelled) return;
          if (created.conversation?.id) {
            setConversationId(created.conversation.id);
            void persistMessages(created.conversation.id, [GREETING]);
            void refreshHistory();
          }
        }
      } catch {
        const localItems = parlerHistoryFromDevice(lang);
        setHistory(localItems);
        setHistoryError(
          "Chats stay on this device. Server history needs a database on the live site."
        );
        if (localItems[0]) {
          const chat = getChatLog(localItems[0].id, lang);
          if (chat) {
            setConversationId(chat.id);
            const restored: Msg[] = chat.messages.map((m) => ({
              role: m.role,
              content: m.content,
              correction: m.correction || null,
            }));
            setMessages(restored.length ? restored : [GREETING]);
          }
        }
      } finally {
        if (!cancelled) setHydrating(false);
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(safety);
      setHydrating(false);
    };
    // Restore once on mount — do not re-run when persist helpers change identity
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
    setMessages([GREETING]);
    setAnkiHint(null);
    setError(null);
    setLastFailed(null);
    try {
      const res = await fetch("/api/conversations", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "chat" }),
      });
      const data = await res.json();
      const id = data.conversation?.id as string | undefined;
      if (res.ok && id) {
        setConversationId(id);
        await persistMessages(id, [GREETING]);
        await refreshHistory();
        return;
      }
    } catch {
      // device fallback
    }
    const localId = `local-${crypto.randomUUID()}`;
    setConversationId(localId);
    saveParlerLog(localId, [GREETING], lang);
    setHistory(parlerHistoryFromDevice(lang));
    setHistoryError(
      "Chats stay on this device. Server history needs a database on the live site."
    );
  }

  async function openConversation(id: string) {
    try {
      const res = await fetch(`/api/conversations/${id}`, {
        credentials: "include",
      });
      const data = await res.json();
      const conv = data.conversation;
      if (!conv) {
        const local = getChatLog(id, lang);
        if (local) {
          setConversationId(local.id);
          setMessages(
            local.messages.map((m) => ({
              role: m.role,
              content: m.content,
              correction: m.correction || null,
            }))
          );
          return;
        }
        setError("That chat could not be opened. Try another one.");
        return;
      }
      setConversationId(conv.id);
      const restored: Msg[] = (conv.messages || [])
        .filter(
          (m: { role: string }) => m.role === "user" || m.role === "assistant"
        )
        .map(
          (m: {
            role: "user" | "assistant";
            content: string;
            meta?: { correction?: Correction } | null;
          }) => ({
            role: m.role,
            content: m.content,
            correction: m.meta?.correction || null,
          })
        );
      setMessages(restored.length ? restored : [GREETING]);
      setAnkiHint(null);
      setError(null);
    } catch {
      setError("That chat could not be opened. Try again.");
    }
  }

  async function removeConversation(id: string) {
    deleteChatLog(id, lang);
    try {
      await fetch(`/api/conversations/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (conversationId === id) {
        await startNewChat();
      } else {
        await refreshHistory();
      }
    } catch {
      setHistory(parlerHistoryFromDevice(lang));
      setHistoryError("That chat could not be deleted.");
    }
  }

  async function send(text?: string) {
    const content = (text ?? kana.finish(input)).trim();
    if (!content || pending) return;
    const last = messages[messages.length - 1];
    const retryingSame =
      last?.role === "user" && last.content === content && Boolean(lastFailed);
    const next: Msg[] = retryingSame
      ? messages
      : [...messages, { role: "user", content }];
    if (!retryingSame) setMessages(next);
    setInput("");
    setPending(true);
    setError(null);
    setLastFailed(null);

    let id = conversationId;
    try {
      id = await ensureConversation();
    } catch {
      // continue chat even if create fails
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
        throw Object.assign(new Error(chatErrorMessage(res.status, data.error)), {
          status: res.status,
        });
      }
      const correction =
        data.correction && typeof data.correction.suggested === "string"
          ? (data.correction as Correction)
          : null;
      const withReply: Msg[] = [
        ...next,
        {
          role: "assistant",
          content: data.reply || "…",
          correction,
        },
      ];
      setMessages(withReply);
      messagesRef.current = withReply;
      if (id) {
        saveParlerLog(id, withReply, lang);
        schedulePersist(id, withReply);
      }
      if (correction) {
        void lessonsFromIssues(
          [
            {
              type: "vocabulary",
              original: correction.original,
              suggestion: correction.suggested,
              explanation: correction.explanation,
            },
          ],
          lang,
          "chat",
          id
        ).then((lessons) => {
          if (!lessons.length) return;
          return fetch("/api/lessons", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lessons }),
          });
        });
      }
      if (data.provider) setProvider(data.provider);
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "The message did not send. Check your connection and retry.";
      setError(message);
      setLastFailed(content);
      if (id) schedulePersist(id, next);
    } finally {
      setPending(false);
      inputRef.current?.focus({ preventScroll: true });
    }
  }

  const showStarters =
    messages.length <= 1 && messages[0]?.role === "assistant" && !pending;

  return (
    <section className="mx-auto flex h-[calc(100dvh-6.5rem)] w-full min-h-[38rem] max-w-6xl min-w-0 flex-col overflow-hidden px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1 sm:h-[calc(100dvh-8rem)] sm:px-6 sm:pt-2 lg:px-8">
      <div className="mb-2 shrink-0">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="hidden text-[11px] font-semibold uppercase tracking-[0.22em] text-citrus sm:block">
              Conversation
            </p>
            <h1 className="brand-display text-xl font-extrabold text-paper sm:text-3xl">
              Talk with Lune
            </h1>
          </div>
          <p className="text-xs text-mist/70">
            Saved for <span className="text-paper">{ownerLabel}</span>
            {hydrating ? " · restoring…" : ""}
          </p>
        </div>
        <div
          className="mt-1.5 rounded-2xl border border-[var(--line)] bg-ink/40 px-3 py-1.5 sm:mt-2 sm:py-2"
          data-testid="chat-engine-status"
        >
          <p className="text-sm font-semibold text-paper">{engine.title}</p>
          <p className={`mt-0.5 text-xs leading-snug text-mist/80 sm:leading-relaxed ${isJa ? "max-sm:line-clamp-1" : ""}`}>
            {engine.detail}
          </p>
        </div>
      </div>

      <div className="grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-2 lg:grid-cols-[240px_minmax(0,1fr)] lg:grid-rows-1 lg:gap-4">
        <aside className="panel-interactive flex min-w-0 shrink-0 items-stretch gap-2 rounded-2xl p-2 lg:min-h-0 lg:flex-col lg:p-3">
          <button
            type="button"
            onClick={() => void startNewChat()}
            className="h-11 shrink-0 self-center rounded-full bg-citrus px-3 py-2 text-sm font-semibold text-ink hover:bg-citrus-dim lg:mb-3 lg:h-auto lg:w-full lg:self-stretch lg:py-2.5"
          >
            New chat
          </button>
          <div className="flex min-w-0 flex-1 flex-col lg:min-h-0">
          <p className="mb-1 hidden px-1 text-[10px] font-semibold uppercase tracking-wide text-mist/50 lg:mb-2 lg:block">
            Past chats
          </p>
          <ul className="flex min-h-[3.25rem] min-w-0 flex-1 gap-2 overflow-x-auto overflow-y-hidden pb-0.5 lg:min-h-0 lg:flex-col lg:space-y-1 lg:gap-0 lg:overflow-x-hidden lg:overflow-y-auto lg:pb-0">
            {history.map((c) => (
              <li key={c.id} className="group relative w-[11.5rem] shrink-0 lg:w-auto lg:shrink">
                <button
                  type="button"
                  onClick={() => void openConversation(c.id)}
                  className={`min-h-11 w-full rounded-xl px-3 py-2 text-left text-sm transition ${
                    c.id === conversationId
                      ? "bg-citrus/15 text-paper"
                      : "text-mist hover:bg-ink/40 hover:text-paper"
                  }`}
                >
                  <span className="line-clamp-1 font-medium lg:line-clamp-2">{c.title}</span>
                  <span className="mt-0.5 block text-[11px] text-mist/60">
                    {formatChatDate(c.updatedAt)}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete chat ${c.title}`}
                  onClick={() => void removeConversation(c.id)}
                  className="absolute right-1 top-1 min-h-8 min-w-8 rounded px-1.5 text-xs text-mist/50 opacity-100 hover:text-ember lg:opacity-0 lg:group-hover:opacity-100"
                >
                  ×
                </button>
              </li>
            ))}
            {!history.length && (
              <li className="px-2 py-3 text-xs text-mist/50">
                {historyError || "No past chats yet."}
              </li>
            )}
          </ul>
          {history.length > 0 && historyError && (
            <p className="mt-2 px-1 text-[11px] text-ember">{historyError}</p>
          )}
          </div>
        </aside>

        <div className="panel-chat relative z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl p-3 sm:p-4">
          <GlossToolbar
            className="mb-2 shrink-0 border-b border-[var(--line)] pb-2"
            glossOn={glossOn}
            pronOn={pronOn}
            glossOnLabel="Translation: On"
            glossOffLabel="Translation: Off"
            pronOnLabel="Pronunciation: On"
            pronOffLabel="Pronunciation: Off"
            hint={
              isJa ? undefined : pronOn || glossOn
                ? "Tap or hover a word to hear it, see the meaning, and save. Toggles only show tips under words."
                : "Tap or hover a word to hear it, see the meaning, and save."
            }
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
            data-testid="chat-scroll"
          >
            {messages.map((m, i) => (
              <div key={`${i}-${m.role}`} className="space-y-1.5">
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
                        label={m.role === "assistant" ? "Hear reply" : "Hear"}
                        compact
                        tone={m.role === "user" ? "on-light" : "on-dark"}
                      />
                    </div>)}
                  </div>
                </div>
                {m.role === "assistant" && m.correction?.suggested && (
                  <details
                    className="ml-1 max-w-[90%] rounded-xl border border-[var(--line)] bg-ink/30 px-3 py-2 text-xs text-mist sm:max-w-[85%]"
                    onToggle={(e) => {
                      if ((e.currentTarget as HTMLDetailsElement).open) {
                        e.currentTarget.scrollIntoView({
                          block: "nearest",
                          behavior: "smooth",
                        });
                      }
                    }}
                  >
                    <summary className="cursor-pointer font-semibold text-citrus">
                      Optional correction
                    </summary>
                    <p className="mt-2 text-paper">
                      {isJa ? (
                        <>
                          Try:{" "}
                          <span className="inline-block align-middle text-base">
                            <HoverSaveWords
                              text={m.correction.suggested}
                              glossEnabled={glossOn}
                              pronunciationEnabled={pronOn}
                              onSaved={(_w, msg) => setAnkiHint(msg)}
                              onError={(msg) => setAnkiHint(msg)}
                            />
                          </span>
                        </>
                      ) : (
                        <>Try: « {m.correction.suggested} »</>
                      )}
                    </p>
                    {m.correction.explanation && (
                      <p className="mt-1 leading-relaxed">
                        {m.correction.explanation}
                      </p>
                    )}
                  </details>
                )}
              </div>
            ))}
            {pending && (
              <div
                className="flex items-center gap-2 text-sm text-mist/80"
                data-testid="chat-loading"
                role="status"
              >
                <span className="inline-flex gap-1" aria-hidden>
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-citrus" />
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-citrus [animation-delay:120ms]" />
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-citrus [animation-delay:240ms]" />
                </span>
                Lune is writing…
              </div>
            )}
          </div>

          {showStarters && (
            <div className="mt-2 flex shrink-0 gap-2 overflow-x-auto pb-1">
              {(isJa ? JA_CHAT_STARTERS : STARTERS).map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => void send(starter)}
                  className="shrink-0 whitespace-nowrap rounded-full border border-[var(--line)] px-3 py-1.5 text-xs text-mist transition hover:border-citrus/40 hover:text-paper"
                >
                  {starter}
                  {isJa && <span className="ml-1.5 text-[11px] text-mist/60">{JA_STARTER_GLOSS[starter]}</span>}
                </button>
              ))}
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
              id="plume-chat-input"
              name="message"
              rows={1}
              inputMode="text"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={!isJa}
              enterKeyHint="send"
              value={input}
              lang={isJa ? "ja" : undefined}
              aria-label={isJa ? "Message in Japanese, romaji or English" : undefined}
              onChange={(e) => setInput(kana.convert(e))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !isImeComposing(e)) {
                  e.preventDefault();
                  void send();
                }
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                const el = e.currentTarget;
                requestAnimationFrame(() => {
                  el.focus({ preventScroll: true });
                });
              }}
              placeholder={isJa ? "メッセージ…" : "Écris en français…"}
              className="pointer-events-auto relative z-50 min-h-[2.75rem] w-full min-w-0 flex-1 resize-none touch-manipulation select-text rounded-[1.75rem] border border-[var(--line)] bg-[#f4fafb] px-4 py-2.5 text-base leading-snug text-black outline-none placeholder:text-black/40 focus:border-citrus/50 sm:min-h-[3.25rem] sm:px-5 sm:py-3 sm:text-lg"
              style={{ WebkitUserSelect: "text", userSelect: "text" }}
            />
            <button
              type="submit"
              disabled={!canSend || pending}
              className="relative z-50 min-h-11 shrink-0 touch-manipulation rounded-full bg-citrus px-4 py-2.5 text-sm font-semibold text-ink hover:bg-citrus-dim disabled:opacity-40 sm:px-6 sm:py-3 sm:text-base"
            >
              {isJa ? "送信" : "Envoyer"}
            </button>
          </form>
          {isJa ? (
            <KanaTypingToggle compact className="mt-1.5" />
          ) : (
            <p className="mt-1.5 text-[11px] text-mist/50">
              Enter sends. Shift+Enter adds a new line.
            </p>
          )}
          {error && (
            <div className="mt-2 flex flex-wrap items-center gap-2" role="alert">
              <p className="text-xs text-ember">{error}</p>
              {lastFailed && (
                <button
                  type="button"
                  onClick={() => void send(lastFailed)}
                  className="rounded-full border border-ember/40 px-2.5 py-1 text-[11px] font-semibold text-ember"
                >
                  Retry
                </button>
              )}
            </div>
          )}
          {ankiHint && (
            <p className="mt-2 max-w-full break-words text-xs text-citrus" role="status">
              {ankiHint}{" "}
              <Link
                href="/cards"
                className="font-semibold underline-offset-2 hover:underline"
              >
                Study cards
              </Link>
            </p>
          )}
          <p className="mt-2 text-[11px] text-mist/45">
            Tip: hover a word → meaning + pronunciation + Save to Anki. Saved
            words are also{" "}
            <Link
              href="/cards"
              className="text-citrus underline-offset-2 hover:underline"
            >
              flash cards
            </Link>
            .
          </p>
        </div>
      </div>
    </section>
  );
}
