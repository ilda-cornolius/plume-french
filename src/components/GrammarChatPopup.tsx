"use client";

import { JaText } from "@/components/JapaneseText";
import { useLanguage } from "@/components/LanguageProvider";
import { isImeComposing } from "@/lib/language";
import { historyFetcherFor } from "@/lib/lang-fetch";
import { useEffect, useRef, useState, useTransition } from "react";
import { upsertChatLog } from "@/lib/chat-log";

type Msg = { role: "user" | "assistant"; content: string };

type GrammarNote = {
  original: string;
  suggestion: string;
  explanation: string;
};

type Props = {
  open: boolean;
  notes: GrammarNote[];
  original: string;
  corrected: string;
  onClose: () => void;
};

function notesPrompt(
  notes: GrammarNote[],
  original: string,
  corrected: string,
  isJa = false
): string {
  const lines = notes.map((note, i) => {
    const pair =
      note.original && note.suggestion
        ? `${note.original} → ${note.suggestion}`
        : note.suggestion || note.original;
    return `${i + 1}. ${pair}${note.explanation ? ` — ${note.explanation}` : ""}`;
  });
  return [
    `Please explain these grammar notes from my ${isJa ? "Japanese" : "French"} rewrite.`,
    original ? `I wrote: ${original}` : "",
    corrected ? `The rewrite is: ${corrected}` : "",
    "",
    ...lines,
    "",
    isJa
      ? "Teach me the rule in simple English with Japanese examples, then ask me one practice question."
      : "Teach me the rule in simple French with a short English gloss, then ask me one practice question.",
  ]
    .filter((line, i, arr) => line !== "" || arr[i - 1] !== "")
    .join("\n");
}

export function GrammarChatPopup({
  open,
  notes,
  original,
  corrected,
  onClose,
}: Props) {
  const lang = useLanguage();
  const isJa = lang === "ja";
  const fetch = historyFetcherFor(lang);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sentKey = useRef<string>("");
  const chatId = useRef<string>("");

  async function persistGrammar(id: string, next: Msg[]) {
    try {
      await fetch(`/api/conversations/${id}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: next.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
    } catch {
      setError("This Ask Lune chat could not be saved. It stays on this device if history fallback is on.");
    }
  }

  async function ensureGrammarConversation(): Promise<string | null> {
    if (conversationId) return conversationId;
    try {
      const listRes = await fetch("/api/conversations?kind=grammar", {
        credentials: "include",
      });
      const listData = await listRes.json();
      const existing = (listData.conversations || [])[0];
      if (existing?.id) {
        setConversationId(existing.id);
        return existing.id as string;
      }
      const createRes = await fetch("/api/conversations", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "grammar" }),
      });
      const created = await createRes.json();
      const id = created.conversation?.id as string | undefined;
      if (id) setConversationId(id);
      return id || null;
    } catch {
      return null;
    }
  }

  useEffect(() => {
    if (!open) return;
    const key = `${original}\n${corrected}\n${notes
      .map((n) => `${n.original}|${n.suggestion}|${n.explanation}`)
      .join("\n")}`;
    if (sentKey.current === key && messages.length) return;
    sentKey.current = key;
    chatId.current = `grammar-${crypto.randomUUID()}`;
    const prompt = isJa ? notesPrompt(notes, original, corrected, true).slice(0, 4000) : notesPrompt(notes, original, corrected);
    const first: Msg[] = [{ role: "user", content: prompt }];
    setMessages(first);
    setError(null);
    upsertChatLog({
      id: chatId.current,
      source: "grammar",
      title: original.trim() || "Ask Lune",
      messages: first,
    }, lang);
    startTransition(async () => {
      try {
        const listRes = await fetch("/api/conversations?kind=grammar", {
          credentials: "include",
        });
        const listData = await listRes.json();
        const latest = (listData.conversations || [])[0];
        if (latest?.id) {
          const detailRes = await fetch(`/api/conversations/${latest.id}`, {
            credentials: "include",
          });
          const detail = await detailRes.json();
          const restored: Msg[] = (detail.conversation?.messages || [])
            .filter((m: { role: string }) => m.role === "user" || m.role === "assistant")
            .map((m: Msg) => ({ role: m.role, content: m.content }));
          if (restored.length > 1 && restored[0]?.content === prompt) {
            setConversationId(latest.id);
            setMessages(restored);
            return;
          }
        }
        const res = await fetch("/api/grammar-chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            notes,
            original,
            corrected,
            messages: first,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Chat failed");
        const withReply: Msg[] = [
          ...first,
          { role: "assistant", content: String(data.reply || "…") },
        ];
        setMessages(withReply);
        upsertChatLog({
          id: chatId.current,
          source: "grammar",
          title: original.trim() || "Ask Lune",
          messages: withReply,
        }, lang);
        const id = await ensureGrammarConversation();
        if (id) await persistGrammar(id, withReply);
      } catch {
        setError("Could not reach Lune. Try again in a moment.");
        setMessages(first);
      }
    });
    // Forward once per open of this note set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, original, corrected, notes]);

  useEffect(() => {
    if (!open) return;
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, pending, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isImeComposing(e)) onClose();
    };
    window.addEventListener("keydown", onKey);
    const t = window.setTimeout(() => inputRef.current?.focus(), 50);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(t);
    };
  }, [open, onClose]);

  if (!open) return null;

  function send() {
    const content = input.trim();
    if (!content || pending) return;
    const next: Msg[] = [...messages, { role: "user", content }];
    setMessages(next);
    setInput("");
    setError(null);
    if (chatId.current) {
      upsertChatLog({
        id: chatId.current,
        source: "grammar",
        title: original.trim() || "Ask Lune",
        messages: next,
      }, lang);
    }
    startTransition(async () => {
      try {
        const res = await fetch("/api/grammar-chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            notes,
            original,
            corrected,
            messages: next,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Chat failed");
        const withReply: Msg[] = [
          ...next,
          { role: "assistant", content: String(data.reply || "…") },
        ];
        setMessages(withReply);
        if (chatId.current) {
          upsertChatLog({
            id: chatId.current,
            source: "grammar",
            title: original.trim() || "Ask Lune",
            messages: withReply,
          }, lang);
        }
        const id = await ensureGrammarConversation();
        if (id) await persistGrammar(id, withReply);
      } catch {
        setError("Could not reach Lune. Try again in a moment.");
      }
    });
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/70 p-3 sm:items-center sm:p-6"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="grammar-chat-title"
        className="panel-chat flex h-[min(88dvh,640px)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[#0c2430] shadow-glow"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
          <div>
            <p
              id="grammar-chat-title"
              className="brand-display text-lg font-bold text-paper"
            >
              {isJa ? "Ask Lune about Japanese" : "Ask Lune"}
            </p>
            <p className="text-xs text-mist">
              Grammar notes from this rewrite, on this page.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 min-w-11 rounded-full px-3 text-sm text-mist hover:text-paper"
            aria-label="Close chat"
          >
            Close
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {messages.map((m, i) => (
            <div
              key={`${i}-${m.role}`}
              className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm leading-relaxed ${
                  m.role === "user"
                    ? "bg-citrus text-ink"
                    : "border border-[var(--line)] bg-ink/50 text-paper"
                }`}
              >
                {isJa && m.role === "assistant" ? <JaText text={m.content} /> : m.content}
              </div>
            </div>
          ))}
          {pending && <p className="text-xs text-mist/60">{isJa ? "Lune is writing…" : "Lune écrit…"}</p>}
          {error && (
            <p className="text-sm text-ember" role="alert">
              {error}
            </p>
          )}
          <div ref={bottomRef} />
        </div>

        <form
          className="flex flex-col gap-2 border-t border-[var(--line)] p-3 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            ref={inputRef}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !isImeComposing(e)) {
                e.preventDefault();
                send();
              }
            }}
            placeholder={isJa ? "Ask in English or answer in Japanese / romaji…" : "Ask about this grammar…"}
            className="min-h-[3rem] w-full flex-1 resize-none rounded-2xl border border-[var(--line)] bg-[#f4fafb] px-3 py-2 text-base text-black outline-none placeholder:text-black/40 focus:border-citrus/50"
          />
          <button
            type="submit"
            disabled={pending || !input.trim()}
            className="min-h-11 rounded-full bg-citrus px-5 py-2 text-sm font-semibold text-ink hover:bg-citrus-dim disabled:opacity-40"
          >
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
