"use client";

import Link from "next/link";
import { useLanguage } from "@/components/LanguageProvider";
import { KanaTypingToggle, useKanaInput } from "@/components/JapaneseText";
import { isImeComposing, langMeta } from "@/lib/language";
import { historyFetcherFor, historyFellBackToDevice } from "@/lib/lang-fetch";
import { DEVICE_HISTORY_NOTE } from "@/lib/conversation-device";
import { lessonsFromIssues, type WordTipIssue } from "@/lib/word-tips";
import type { VocabularyLesson } from "@/lib/lessons";
import { WordTipsList } from "@/components/WordTipsList";
import { JA_WRITING_EXAMPLES } from "@/lib/ja/content";
import { localTokens } from "@/lib/ja/client-gloss";
import { contentReading } from "@/lib/ja/tokenizer";
import { cardBack } from "@/lib/ja/notebook";
import { useCallback, useEffect, useState, useTransition } from "react";
import { awardPracticeXp } from "@/lib/progress";
import { notifyProgressUpdated } from "@/components/LevelBadge";
import {
  HoverSaveWords,
  readGlossEnabled,
  writeGlossEnabled,
  readPronunciationEnabled,
  writePronunciationEnabled,
} from "@/components/HoverSaveWords";
import { GlossToolbar } from "@/components/GlossToolbar";
import { GrammarChatPopup } from "@/components/GrammarChatPopup";
import { AnkiSaveDeckPicker } from "@/components/AnkiSaveDeckPicker";
import { HearFrench } from "@/components/HearFrench";
import { readAnkiSaveDeck } from "@/lib/anki-save-deck";
import { rememberFlashCards } from "@/lib/flash-cards-local";

type Issue = WordTipIssue;

type RewriteResult = {
  original: string;
  corrected: string;
  intent: string;
  issues: Issue[];
  source: "gemini" | "groq" | "openai" | "local-ai";
  model?: string;
  aiConfigured?: boolean;
};

type ConvSummary = {
  id: string;
  title: string;
  updatedAt: string;
  preview: string | null;
};

const EXAMPLES = [
  "I went to the store today",
  "je want to le store",
  "j'ai un pomme",
  "I want to eat avec mon friend",
  "where is le bathroom",
  "today je am happy",
];

const typeLabel: Record<string, string> = {
  intent: "Intent",
  grammar: "Grammar",
  gender: "Gender",
  spelling: "Spelling",
  vocabulary: "Vocabulary",
  style: "Style",
  other: "Note",
};

function isGrammarNote(issue: Issue): boolean {
  return issue.type === "grammar" || issue.type === "style";
}

function engineLabel(result: RewriteResult): string {
  if (result.source === "local-ai") {
    return "local AI (Franglais) — set GEMINI_API_KEY for Gemini rewrites";
  }
  const name =
    result.source === "gemini"
      ? "Gemini"
      : result.source === "groq"
        ? "Groq"
        : "OpenAI";
  return `${name}${result.model ? ` (${result.model})` : ""}`;
}

function jaBack(front: string, meaning: string): string {
  const reading = contentReading(localTokens(front));
  return cardBack(meaning || "Sentence from Lune writing practice", reading?.kana, reading?.romaji);
}

/** The server accepts at most 2,048 characters of metadata per message. */
function fitIssues(issues: Issue[], budget: number): Issue[] {
  const out: Issue[] = [];
  for (const i of issues) {
    budget -= JSON.stringify(i).length + 1;
    if (budget < 0) break;
    out.push(i);
  }
  return out;
}

export function WritingPractice() {
  const lang = useLanguage();
  const isJa = lang === "ja";
  const fetch = historyFetcherFor(lang);
  const kana = useKanaInput(isJa);
  const [text, setText] = useState("");
  const [result, setResult] = useState<RewriteResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [activeProvider, setActiveProvider] = useState<string | null>(null);
  const [xpNote, setXpNote] = useState<string | null>(null);
  const [ankiMsg, setAnkiMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [savingAnki, setSavingAnki] = useState(false);
  const [history, setHistory] = useState<ConvSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [ownerLabel, setOwnerLabel] = useState("This browser");
  const [glossOn, setGlossOn] = useState(true);
  const [pronOn, setPronOn] = useState(true);
  const [grammarChatOpen, setGrammarChatOpen] = useState(false);
  const [historyNote, setHistoryNote] = useState<string | null>(null);
  const [lessons, setLessons] = useState<VocabularyLesson[]>([]);
  const restored = useState({ current: false })[0];

  useEffect(() => {
    setGlossOn(readGlossEnabled(lang));
    setPronOn(readPronunciationEnabled(lang));
  }, [lang]);

  const refreshLessons = useCallback(async () => {
    try {
      const res = await fetch("/api/lessons", { credentials: "include" });
      const data = await res.json();
      if (data.ownerLabel) setOwnerLabel(data.ownerLabel);
      if (data.store === "device" || historyFellBackToDevice(lang)) {
        setHistoryNote(data.note || DEVICE_HISTORY_NOTE);
      }
      setLessons(Array.isArray(data.lessons) ? data.lessons : []);
    } catch {
      setHistoryNote(DEVICE_HISTORY_NOTE);
    }
  }, [fetch, lang]);

  const refreshHistory = useCallback(async () => {
    try {
      const res = await fetch("/api/conversations?kind=writing", {
        credentials: "include",
      });
      const data = await res.json();
      if (data.ownerLabel) setOwnerLabel(data.ownerLabel);
      if (!res.ok) {
        setHistoryNote(
          data.error ||
            "Past writing could not be loaded from the server. Saved tips stay on this device."
        );
      } else if (data.store === "device" || historyFellBackToDevice(lang)) {
        setHistoryNote(data.note || DEVICE_HISTORY_NOTE);
      } else {
        setHistoryNote(null);
      }
      const items = (data.conversations || []).map(
        (c: { id: string; title: string; updatedAt: string; preview?: string | null }) => ({
          id: c.id,
          title: c.title,
          updatedAt: c.updatedAt,
          preview: c.preview ?? null,
        })
      );
      setHistory(items);
      return items as ConvSummary[];
    } catch {
      setHistoryNote(DEVICE_HISTORY_NOTE);
      return [] as ConvSummary[];
    }
  }, [fetch, lang]);

  useEffect(() => {
    fetch("/api/correct")
      .then((r) => r.json())
      .then((d) => {
        setAiReady(Boolean(d.aiConfigured));
        setActiveProvider(d.active || null);
      })
      .catch(() => setAiReady(false));
    void (async () => {
      const items = await refreshHistory();
      await refreshLessons();
      const latestSaved = items.find((item) => item.preview) || items[0];
      if (!restored.current && latestSaved) {
        restored.current = true;
        await openWriting(latestSaved.id);
      }
    })();
    // Restore the latest rewrite once so Word tips survive a reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetch, refreshHistory, refreshLessons]);

  async function saveWritingSession(data: RewriteResult) {
    try {
      let id = activeId;
      if (!id) {
        const createRes = await fetch("/api/conversations", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "writing" }),
        });
        const created = await createRes.json();
        id = (created.conversation?.id as string | undefined) ?? null;
        if (id) setActiveId(id);
        if (!createRes.ok || !id) {
          setHistoryNote(
            created.error ||
              "This rewrite could not be saved on the server. It is kept on this device."
          );
        }
      }
      if (!id) {
        setHistoryNote(DEVICE_HISTORY_NOTE);
        return;
      }
      const saveRes = await fetch(`/api/conversations/${id}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [
            { role: "user", content: data.original },
            {
              role: "assistant",
              content: data.corrected,
              meta: {
                intent: data.intent,
                issues: fitIssues(data.issues, 1900 - data.intent.length),
                source: data.source,
                model: data.model,
              },
            },
          ],
        }),
      });
      if (!saveRes.ok) {
        setHistoryNote(
          "This rewrite could not be saved on the server. It is kept on this device."
        );
      }
      const lessonPayload = await lessonsFromIssues(
        data.issues || [],
        lang,
        "writing",
        id
      );
      if (lessonPayload.length) {
        await fetch("/api/lessons", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lessons: lessonPayload }),
        });
      }
      void refreshHistory();
      void refreshLessons();
    } catch {
      setHistoryNote(DEVICE_HISTORY_NOTE);
    }
  }

  async function openWriting(id: string) {
    try {
      const res = await fetch(`/api/conversations/${id}`, {
        credentials: "include",
      });
      const data = await res.json();
      const conv = data.conversation;
      if (!conv) return;
      setActiveId(conv.id);
      const userMsg = (conv.messages || []).find(
        (m: { role: string }) => m.role === "user"
      );
      const asst = (conv.messages || []).find(
        (m: { role: string }) => m.role === "assistant"
      );
      if (userMsg) setText(userMsg.content);
      if (asst) {
        const meta = (asst.meta || {}) as Partial<RewriteResult>;
        let issues = Array.isArray(meta.issues) ? (meta.issues as Issue[]) : [];
        if (!issues.length) {
          const lessonRes = await fetch("/api/lessons", { credentials: "include" });
          const lessonData = await lessonRes.json();
          const matched = (lessonData.lessons || []).filter(
            (lesson: VocabularyLesson) => lesson.sourceId === conv.id
          ) as VocabularyLesson[];
          issues = matched.map((lesson) => ({
            type: lesson.type,
            original: lesson.original,
            suggestion: lesson.suggestion,
            explanation: lesson.explanation,
          }));
        }
        setResult({
          original: userMsg?.content || "",
          corrected: asst.content,
          intent: String(meta.intent || ""),
          issues,
          source: (meta.source as RewriteResult["source"]) || "local-ai",
          model: meta.model,
        });
      }
    } catch {
      setHistoryNote("That rewrite could not be opened. Try again.");
    }
  }

  function runRewrite(value?: string) {
    const payload = (value ?? kana.finish(text)).trim();
    if (!payload) return;
    setError(null);
    setAnkiMsg(null);
    setGrammarChatOpen(false);
    startTransition(async () => {
      try {
        const res = await fetch("/api/correct", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: payload }),
        });
        if (!res.ok) throw new Error("Rewrite request failed");
        const data = (await res.json()) as RewriteResult;
        setResult(data);
        if (typeof data.aiConfigured === "boolean") {
          setAiReady(data.aiConfigured);
        }
        const award = awardPracticeXp({
          lang,
          issueCount: data.issues?.length || 0,
          hadChange: data.corrected.trim() !== data.original.trim(),
        });
        notifyProgressUpdated();
        setXpNote(
          award.leveledUp
            ? `+${award.gained} XP · Level up! Now ${isJa ? "Lv" : "Nv"} ${award.state.level}`
            : `+${award.gained} XP`
        );
        void saveWritingSession(data);
      } catch {
        setError("Could not rewrite right now. Try again in a moment.");
      }
    });
  }

  async function saveToAnki() {
    if (!result) return;
    setSavingAnki(true);
    setAnkiMsg(null);
    const cards = [
      {
        front: result.corrected,
        back: isJa ? jaBack(result.corrected, result.intent) : result.intent || "Phrase apprise dans Lune",
        tags: [...langMeta(lang).ankiTags, "phrase"],
      },
      ...result.issues
        .filter((i) =>
          ["vocabulary", "gender", "spelling"].includes(i.type)
        )
        .map((i) => ({
          front: i.suggestion || i.original,
          back: isJa ? jaBack(i.suggestion || i.original, i.explanation) : i.explanation,
          tags: [...langMeta(lang).ankiTags, i.type],
        })),
    ];
    try {
      await rememberFlashCards(
        cards.map((c) => ({
          front: c.front,
          meaning: c.back,
          pronunciation: "",
          source: "writing",
        })),
        lang
      );
    } catch {
      // Device copy is best-effort; still try Anki
    }
    try {
      const res = await fetch("/api/anki/add-notes", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cards, deckName: readAnkiSaveDeck(lang) }),
      });
      const data = await res.json();
      if (!res.ok) {
        const ankiBit = data.needsConnect
          ? "Connect AnkiWeb on the Anki page to also upload."
          : data.error || "Upload failed";
        setAnkiMsg(`Saved to flash cards in Lune. ${ankiBit}`);
        return;
      }
      setAnkiMsg(
        `${data.message || `Saved ${data.added} card(s) to AnkiWeb.`} Ready to study in Lune.`
      );
    } catch {
      setAnkiMsg(
        "Saved to flash cards in Lune. Could not reach Anki upload endpoint."
      );
    } finally {
      setSavingAnki(false);
    }
  }

  function newSession() {
    setActiveId(null);
    setText("");
    setResult(null);
    setAnkiMsg(null);
    setXpNote(null);
    setGrammarChatOpen(false);
  }

  const wordTips = result?.issues.filter((issue) => !isGrammarNote(issue)) ?? [];
  const grammarNotes = result?.issues.filter(isGrammarNote) ?? [];

  return (
    <section
      id="practice"
      className="mx-auto w-full min-w-0 max-w-6xl scroll-mt-4 px-3 pb-[max(5rem,env(safe-area-inset-bottom))] pt-1 sm:px-6 sm:pt-4 lg:px-8"
    >
      <div className="mb-5 max-w-2xl animate-rise">
        <h2 className="brand-display text-2xl font-extrabold text-paper sm:text-3xl">
          {isJa ? "書く · Write" : "Écrire"}
        </h2>
        <p className="mt-2 text-base leading-relaxed text-mist sm:text-lg">
          {isJa ? "Type Japanese, romaji, English or a mix." : "Type mixed French and English."} Sessions save for{" "}
          <span className="text-paper">{ownerLabel}</span>. {isJa ? "Tap a word for meaning and reading." : "Tap a word to hear it, see the meaning, and save."} Saved words become{" "}
          <Link
            href="/cards"
            className="text-citrus underline-offset-2 hover:underline"
          >
            flash cards
          </Link>
          .
        </p>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[200px_minmax(0,1fr)]">
        <aside className="panel-interactive flex max-h-44 min-w-0 flex-col rounded-2xl p-3 lg:max-h-[70vh]">
          <button
            type="button"
            onClick={newSession}
            className="mb-3 min-h-11 w-full rounded-full bg-citrus px-3 py-2.5 text-sm font-semibold text-ink hover:bg-citrus-dim"
          >
            New rewrite
          </button>
          <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-wide text-mist/50">
            Past writing
          </p>
          <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-1 lg:flex-col lg:space-y-1 lg:gap-0 lg:overflow-y-auto lg:pb-0">
            {history.map((c) => (
              <li key={c.id} className="shrink-0 lg:shrink">
                <button
                  type="button"
                  onClick={() => void openWriting(c.id)}
                  className={`min-h-11 w-max max-w-[14rem] rounded-xl px-3 py-2 text-left text-sm transition lg:w-full lg:max-w-none ${
                    c.id === activeId
                      ? "bg-citrus/15 text-paper"
                      : "text-mist hover:bg-ink/40 hover:text-paper"
                  }`}
                >
                  <span className="line-clamp-2 font-medium">{c.title}</span>
                </button>
              </li>
            ))}
            {!history.length && (
              <li className="px-2 py-3 text-xs text-mist/50">
                No saved rewrites yet.
              </li>
            )}
          </ul>
          {historyNote && (
            <p className="mt-2 px-1 text-[11px] leading-snug text-ember" data-testid="history-note">
              {historyNote}
            </p>
          )}
        </aside>

        <div className="min-w-0 max-w-full">
          <div className="panel-interactive animate-rise-delay min-w-0 max-w-full rounded-2xl p-4 shadow-glow sm:p-6">
            <GlossToolbar
              className="mb-4 border-b border-[var(--line)] pb-3"
              glossOn={glossOn}
              pronOn={pronOn}
              onGlossChange={(on) => {
                setGlossOn(on);
                writeGlossEnabled(on, lang);
              }}
              onPronChange={(on) => {
                setPronOn(on);
                writePronunciationEnabled(on, lang);
              }}
            />
            <label htmlFor="french-input" className="sr-only">
              Mixed {langMeta(lang).name} or English practice text
            </label>
            <textarea
              id="french-input"
              value={text}
              lang={isJa ? "ja" : undefined}
              onChange={(e) => setText(kana.convert(e))}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !isImeComposing(e)) {
                  e.preventDefault();
                  runRewrite();
                }
              }}
              placeholder={isJa ? "自由に書いてください… I want 寿司" : "Écrivez librement… je want to le store"}
              rows={5}
              className="w-full resize-y rounded-xl border border-[var(--line)] bg-[#f4fafb] px-4 py-4 text-xl leading-relaxed text-black outline-none transition placeholder:text-black/40 focus:border-citrus/50 focus:ring-2 focus:ring-citrus/20 sm:text-2xl"
            />
            {isJa && <KanaTypingToggle className="mt-2" />}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => runRewrite()}
                disabled={pending || !text.trim()}
                className="rounded-full bg-citrus px-7 py-3 text-base font-semibold text-ink transition hover:bg-citrus-dim disabled:cursor-not-allowed disabled:opacity-40"
              >
                {pending ? "Rewriting…" : `Rewrite in ${langMeta(lang).name}`}
              </button>
              <span className="text-xs text-mist/60">⌘/Ctrl + Enter</span>
              {aiReady !== null && (
                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${
                    aiReady
                      ? "bg-citrus/15 text-citrus"
                      : "bg-ink-3 text-mist"
                  }`}
                >
                  {aiReady
                    ? `AI on${activeProvider ? ` · ${activeProvider}` : ""}`
                    : "Local AI path"}
                </span>
              )}
              {xpNote && (
                <span className="text-xs font-medium text-ember">{xpNote}</span>
              )}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              {(isJa ? JA_WRITING_EXAMPLES : EXAMPLES).map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => {
                    setText(ex);
                    runRewrite(ex);
                  }}
                  className="rounded-full border border-[var(--line)] px-3 py-1 text-xs text-mist transition hover:border-citrus/40 hover:text-paper"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p className="mt-4 text-sm text-ember" role="alert">
              {error}
            </p>
          )}

          {result && (
            <div className="mt-8 animate-rise-late space-y-5">
              {result.intent && (
                <p className="text-sm text-mist">
                  <span className="font-semibold text-paper">Intent: </span>
                  {result.intent}
                </p>
              )}

              <div className="panel-interactive min-w-0 max-w-full overflow-x-clip rounded-2xl p-5 sm:p-6">
                <p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-mist">
                  {langMeta(lang).name}
                </p>
                <div className={isJa ? "mt-2 min-w-0 max-w-full break-words text-2xl font-bold text-citrus sm:text-3xl" : "brand-display mt-2 min-w-0 max-w-full break-words text-3xl font-bold text-citrus sm:text-4xl"}>
                  <HoverSaveWords
                    text={result.corrected}
                    glossEnabled={glossOn}
                    pronunciationEnabled={pronOn}
                    onSaved={(_w, msg) => setAnkiMsg(msg)}
                    onError={(msg) => setAnkiMsg(msg)}
                  />
                </div>
                {result.corrected.trim() !== result.original.trim() && (
                  <p className="mt-3 text-sm text-mist/70">
                    From:{" "}
                    <span className="line-through decoration-mist/40">
                      {result.original}
                    </span>
                  </p>
                )}
                <div className="mt-4 flex flex-wrap items-start gap-2">
                  {!isJa && <HearFrench
                    text={result.corrected}
                    label="Hear sentence"
                  />}
                  <button
                    type="button"
                    onClick={saveToAnki}
                    disabled={savingAnki}
                    className="rounded-full border border-citrus/40 bg-citrus/10 px-4 py-2 text-sm font-semibold text-citrus hover:bg-citrus/20 disabled:opacity-40"
                  >
                    {savingAnki ? "Uploading…" : "Save phrase to AnkiWeb"}
                  </button>
                </div>
                <AnkiSaveDeckPicker className="mt-3" />
                {ankiMsg && (
                  <p className="mt-3 max-w-full break-words text-sm text-mist" role="status">
                    {ankiMsg}{" "}
                    <Link
                      href="/cards"
                      className="font-semibold text-citrus underline-offset-2 hover:underline"
                    >
                      Study cards
                    </Link>
                  </p>
                )}
              </div>

              {wordTips.length > 0 && (
                <WordTipsList
                  issues={wordTips}
                  glossOn={glossOn}
                  pronOn={pronOn}
                  onSaved={setAnkiMsg}
                  onError={setAnkiMsg}
                />
              )}

              {lessons.length > 0 && (
                <section aria-labelledby="saved-lessons-heading" data-testid="saved-lessons">
                  <h3
                    id="saved-lessons-heading"
                    className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-mist"
                  >
                    Saved vocabulary lessons
                  </h3>
                  <ul className="space-y-3">
                    {lessons.slice(0, 12).map((lesson) => (
                      <li
                        key={lesson.id}
                        className="panel-interactive rounded-xl px-4 py-3"
                      >
                        <p className="text-sm text-mist">
                          <span className="text-ember/90">{lesson.original}</span>
                          <span className="mx-2 text-mist/40">→</span>
                          <span className="text-paper">{lesson.suggestion}</span>
                        </p>
                        {lesson.words.length > 0 && (
                          <ul className="mt-2 space-y-1">
                            {lesson.words.map((word, i) => (
                              <li key={`${lesson.id}-${word.word}-${i}`} className="text-sm text-mist">
                                <span className="font-semibold text-paper">{word.word}</span>
                                {word.meaning ? ` · ${word.meaning}` : ""}
                                {word.pronunciation ? ` · ${word.pronunciation}` : ""}
                              </li>
                            ))}
                          </ul>
                        )}
                        <p className="mt-2 text-sm leading-relaxed text-mist">
                          {lesson.explanation}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {grammarNotes.length > 0 && (
                <section
                  aria-labelledby="grammar-notes-heading"
                  className="panel-interactive rounded-2xl p-4 sm:p-5"
                >
                  <div className="mb-3 flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <h3
                      id="grammar-notes-heading"
                      className="text-xs font-semibold uppercase tracking-[0.18em] text-mist"
                    >
                      Grammar notes
                    </h3>
                    <button
                      type="button"
                      onClick={() => setGrammarChatOpen(true)}
                      className="min-h-11 w-full rounded-full border border-citrus/40 bg-citrus/10 px-4 py-2 text-sm font-semibold text-citrus hover:bg-citrus/20 sm:w-auto"
                    >
                      Ask Lune about these notes
                    </button>
                  </div>
                  <ul className="space-y-3">
                    {grammarNotes.map((issue, i) => (
                      <li
                        key={`grammar-${issue.original}-${i}`}
                        className="rounded-xl border border-[var(--line)] px-4 py-3"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-ink-3 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-citrus">
                            {typeLabel[issue.type] || issue.type}
                          </span>
                          {issue.original && issue.suggestion && (
                            <span className="text-sm text-mist">
                              <span className="text-ember/90">{issue.original}</span>
                              <span className="mx-2 text-mist/40">→</span>
                              <span className="text-paper">{issue.suggestion}</span>
                            </span>
                          )}
                        </div>
                        <p className="mt-2 text-sm leading-relaxed text-mist">
                          {issue.explanation}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <p className="text-[11px] text-mist/45">
                Engine: {isJa && result.source === "local-ai" ? "built-in Japanese translator — sign in with Gemini configured for freer rewrites" : engineLabel(result)}
              </p>
            </div>
          )}
        </div>
      </div>
      {result && (
        <GrammarChatPopup
          open={grammarChatOpen}
          notes={grammarNotes}
          original={result.original}
          corrected={result.corrected}
          onClose={() => setGrammarChatOpen(false)}
        />
      )}
    </section>
  );
}
