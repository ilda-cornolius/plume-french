"use client";

import { useCallback, useEffect, useState } from "react";
import { AnkiSaveDeckPicker } from "@/components/AnkiSaveDeckPicker";
import { useLanguage } from "@/components/LanguageProvider";
import { readAnkiSaveDeck } from "@/lib/anki-save-deck";
import {
  collectSavedChats,
  dayContentHash,
  groupChatsByDay,
  readDaySummary,
  sourceLabel,
  writeDaySummary,
  type ChatLog,
  type DayGroup,
  type DaySummaryCache,
} from "@/lib/chat-log";
import { ON_DEVICE_SUMMARY_NOTICE } from "@/lib/grammar-day-summary";
import { cardsFromDayNotes } from "@/lib/grammar-notes-anki";

type ServerMessage = {
  role: string;
  content: string;
  createdAt?: string;
  meta?: {
    correction?: {
      original?: string;
      suggested?: string;
      explanation?: string;
    } | null;
    original?: string | null;
    intent?: string | null;
  } | null;
};

function mapServerChat(
  conv: {
    id: string;
    kind: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    preview: string | null;
    messages?: ServerMessage[];
  },
  source: ChatLog["source"]
): ChatLog {
  const messages = (conv.messages || [])
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
      createdAt: m.createdAt || conv.updatedAt,
      original: m.meta?.original || undefined,
      intent: m.meta?.intent || undefined,
      correction:
        m.meta?.correction?.suggested
          ? {
              original: m.meta.correction.original || m.content,
              suggested: m.meta.correction.suggested,
              explanation: m.meta.correction.explanation || "",
            }
          : null,
    }));
  return {
    id: conv.id,
    source,
    title: conv.title,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
    preview: conv.preview,
    messages,
  };
}

async function loadServerKind(
  kind: "chat" | "cahier" | "grammar"
): Promise<ChatLog[] | null> {
  const source = kind === "chat" ? "parler" : kind;
  const listRes = await fetch(`/api/conversations?kind=${kind}`, {
    credentials: "include",
  });
  if (!listRes.ok) return null;
  const listData = await listRes.json();
  const items: { id: string }[] = (listData.conversations || []).slice(0, 20);
  const chats: ChatLog[] = [];
  for (const item of items) {
    try {
      const detailRes = await fetch(`/api/conversations/${item.id}`, {
        credentials: "include",
      });
      if (!detailRes.ok) continue;
      const detail = await detailRes.json();
      if (detail.conversation?.id) {
        chats.push(mapServerChat(detail.conversation, source));
      }
    } catch {
      // keep going with the chats that did load
    }
  }
  return chats;
}

export function GrammarNotes() {
  return useLanguage() === "ja"
    ? <p className="p-6 text-center text-mist">Switch to French to view your French grammar notes.</p>
    : <FrenchGrammarNotes />;
}

function FrenchGrammarNotes() {
  const [groups, setGroups] = useState<DayGroup[]>([]);
  const [summaries, setSummaries] = useState<Record<string, DaySummaryCache>>(
    {}
  );
  const [loading, setLoading] = useState(true);
  const [summarizing, setSummarizing] = useState<string | null>(null);
  const [deviceOnly, setDeviceOnly] = useState(false);
  const [openChat, setOpenChat] = useState<string | null>(null);
  const [savingDay, setSavingDay] = useState<string | null>(null);
  const [saveNote, setSaveNote] = useState<Record<string, string>>({});

  const summarizeDay = useCallback(async (group: DayGroup, saved: DaySummaryCache[], signedIn: boolean) => {
    const hash = dayContentHash(group.chats);
    const cached = saved.find(s => s.day === group.day && s.hash === hash) ?? readDaySummary(group.day, hash);
    if (cached) {
      setSummaries((prev) => ({ ...prev, [group.day]: cached }));
      return;
    }
    setSummarizing(group.day);
    try {
      const res = await fetch("/api/grammar-notes/summary", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          day: group.day,
          chats: group.chats.map((c) => ({
            source: sourceLabel(c.source),
            title: c.title,
            messages: c.messages.map((m) => ({
              role: m.role,
              content: m.content,
              original: m.original,
              correction: m.correction || undefined,
            })),
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      const summary =
        typeof data.summary === "string" && data.summary.trim()
          ? data.summary.trim()
          : ON_DEVICE_SUMMARY_NOTICE;
      const entry: DaySummaryCache = {
        day: group.day,
        hash,
        summary,
        engine:
          data.engine === "gemini" ||
          data.engine === "groq" ||
          data.engine === "openai"
            ? data.engine
            : "on-device",
        notice:
          typeof data.notice === "string"
            ? data.notice
            : data.engine === "on-device" || !res.ok
              ? ON_DEVICE_SUMMARY_NOTICE
              : null,
      };
      writeDaySummary(entry);
      if (signedIn && entry.engine !== "on-device") {
        void fetch("/api/grammar-notes/saved", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(entry),
        }).then(res => { if (!res.ok) setDeviceOnly(true); }).catch(() => setDeviceOnly(true));
      }
      setSummaries((prev) => ({ ...prev, [group.day]: entry }));
    } catch {
      const entry: DaySummaryCache = {
        day: group.day,
        hash,
        summary: "The summary could not be loaded. Open this day again in a moment.",
        engine: "on-device",
        notice: ON_DEVICE_SUMMARY_NOTICE,
      };
      setSummaries((prev) => ({ ...prev, [group.day]: entry }));
    } finally {
      setSummarizing((current) => (current === group.day ? null : current));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      let extra: ChatLog[] = [];
      let serverOk = false;
      try {
        const [parler, cahier, grammar] = await Promise.all([
          loadServerKind("chat"),
          loadServerKind("cahier"),
          loadServerKind("grammar"),
        ]);
        if (parler && cahier) {
          serverOk = true;
          extra = [...parler, ...cahier, ...(grammar || [])];
        }
      } catch {
        serverOk = false;
      }
      const archive = await fetch("/api/grammar-notes/saved", { cache: "no-store" })
        .then(res => res.ok ? res.json() : null).catch(() => null);
      const saved = archive?.rows?.map((r: {entry: DaySummaryCache}) => r.entry) || [];
      if (cancelled) return;
      setDeviceOnly(!serverOk);
      const nextGroups = groupChatsByDay(collectSavedChats(extra));
      setGroups(nextGroups);
      setLoading(false);
      for (const group of nextGroups) {
        if (cancelled) return;
        await summarizeDay(group, saved, !!archive?.signedIn);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [summarizeDay]);

  async function saveDayToAnki(group: DayGroup) {
    const summary = summaries[group.day]?.summary || "";
    const cards = cardsFromDayNotes(group.chats, summary);
    if (!cards.length) {
      setSaveNote((prev) => ({
        ...prev,
        [group.day]: "No grammar points, corrections, or phrases to save yet.",
      }));
      return;
    }
    setSavingDay(group.day);
    setSaveNote((prev) => ({ ...prev, [group.day]: "" }));
    try {
      const res = await fetch("/api/anki/add-notes", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deckName: readAnkiSaveDeck(),
          cards,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSaveNote((prev) => ({
          ...prev,
          [group.day]: data.needsConnect
            ? "Connect AnkiWeb on the Anki page first, then save again."
            : data.error || "Upload failed",
        }));
        return;
      }
      setSaveNote((prev) => ({
        ...prev,
        [group.day]:
          data.message || `Saved ${data.added} card(s) to AnkiWeb.`,
      }));
    } catch {
      setSaveNote((prev) => ({
        ...prev,
        [group.day]: "Could not reach Anki upload endpoint.",
      }));
    } finally {
      setSavingDay((current) => (current === group.day ? null : current));
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-5xl min-w-0 flex-col px-3 pb-[max(4rem,env(safe-area-inset-bottom))] pt-1 sm:px-6 sm:pt-3 lg:px-8">
      <div className="mb-4 max-w-3xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-citrus">
          Review
        </p>
        <h1 className="brand-display text-2xl font-extrabold text-paper sm:text-4xl">
          Grammar notes
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-mist sm:text-base">
          Saved chats from Cahier, Parler, and Ask Lune, grouped by day. Each
          day has a short grammar summary of corrections, rules, and useful
          phrases from those chats.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-mist/80" role="status">
          {deviceOnly
            ? "This site has no database for chat history, so logs and summaries stay on this device."
            : "A copy of each chat stays on this device. Saved history is also loaded when the site has a database."}
        </p>
        <AnkiSaveDeckPicker className="mt-3" />
      </div>

      {loading && (
        <p className="text-sm text-mist" role="status">
          Loading saved chats…
        </p>
      )}

      {!loading && groups.length === 0 && (
        <div className="panel-interactive rounded-2xl p-5">
          <p className="text-paper">No saved chats yet.</p>
          <p className="mt-2 text-sm text-mist">
            Chat on Cahier or Parler, or ask Lune about grammar notes on
            Écrire. Those chats will show up here under today&apos;s date.
          </p>
        </div>
      )}

      <div className="space-y-5">
        {groups.map((group) => {
          const summary = summaries[group.day];
          return (
            <article
              key={group.day}
              className="panel-interactive min-w-0 rounded-2xl p-4 sm:p-5"
              data-testid={`grammar-day-${group.day}`}
            >
              <h2 className="brand-display text-xl font-bold text-paper sm:text-2xl">
                {group.heading}
              </h2>
              <p className="mt-1 text-xs uppercase tracking-wide text-mist/60">
                {group.chats.length} chat{group.chats.length === 1 ? "" : "s"}
              </p>

              <div className="mt-3 rounded-xl border border-[var(--line)] bg-ink/40 px-3 py-3 sm:px-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-citrus">
                  Grammar summary
                </p>
                {summarizing === group.day && !summary && (
                  <p className="mt-2 text-sm text-mist" role="status">
                    Writing the summary from these chats…
                  </p>
                )}
                {summary && (
                  <>
                    <pre className="mt-2 whitespace-pre-wrap font-sans text-sm leading-relaxed text-paper">
                      {summary.summary}
                    </pre>
                    {summary.notice && (
                      <p className="mt-2 text-xs text-mist/80" role="status">
                        {summary.notice}
                      </p>
                    )}
                  </>
                )}
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={() => void saveDayToAnki(group)}
                    disabled={savingDay === group.day || (!summary && summarizing === group.day)}
                    className="min-h-11 rounded-full border border-citrus/40 bg-citrus/10 px-4 py-2 text-sm font-semibold text-citrus hover:bg-citrus/20 disabled:opacity-40"
                    data-testid={`save-grammar-day-${group.day}`}
                  >
                    {savingDay === group.day
                      ? "Saving…"
                      : "Save day’s notes to Anki"}
                  </button>
                </div>
                <AnkiSaveDeckPicker compact className="mt-3" />
                {saveNote[group.day] && (
                  <p className="mt-2 text-sm text-mist" role="status">
                    {saveNote[group.day]}
                  </p>
                )}
              </div>

              <ul className="mt-4 space-y-3">
                {group.chats.map((chat) => {
                  const key = `${group.day}:${chat.id}`;
                  const open = openChat === key;
                  return (
                    <li
                      key={key}
                      className="rounded-xl border border-[var(--line)] px-3 py-3"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenChat(open ? null : key)}
                        className="flex min-h-11 w-full items-start justify-between gap-3 text-left"
                      >
                        <span>
                          <span className="block text-sm font-semibold text-paper">
                            {chat.title}
                          </span>
                          <span className="mt-0.5 block text-xs text-mist/70">
                            {sourceLabel(chat.source)}
                            {chat.preview ? ` · ${chat.preview}` : ""}
                          </span>
                        </span>
                        <span className="shrink-0 text-xs text-citrus">
                          {open ? "Hide" : "Show chat"}
                        </span>
                      </button>
                      {open && (
                        <div className="mt-3 space-y-2">
                          {chat.messages.map((m, i) => (
                            <div
                              key={`${chat.id}-${i}`}
                              className={`flex ${
                                m.role === "user"
                                  ? "justify-end"
                                  : "justify-start"
                              }`}
                            >
                              <div
                                className={`max-w-[92%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm leading-relaxed ${
                                  m.role === "user"
                                    ? "bg-citrus text-ink"
                                    : "border border-[var(--line)] bg-ink/50 text-paper"
                                }`}
                              >
                                {m.content}
                                {m.original && m.original !== m.content && (
                                  <p
                                    className={`mt-1 text-xs ${
                                      m.role === "user"
                                        ? "text-ink/70"
                                        : "text-mist"
                                    }`}
                                  >
                                    You wrote: {m.original}
                                  </p>
                                )}
                                {m.correction?.suggested && (
                                  <p className="mt-1 text-xs text-mist">
                                    Try: {m.correction.suggested}
                                    {m.correction.explanation
                                      ? ` — ${m.correction.explanation}`
                                      : ""}
                                  </p>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </article>
          );
        })}
      </div>
    </section>
  );
}
