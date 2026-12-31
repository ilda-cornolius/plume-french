"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import type { AnkiCollectionData, AnkiNoteSummary } from "@/lib/ankiweb";
import { ankiFieldText } from "@/lib/anki-field-text";
import { FuriganaToggle, JaRuby, useFurigana, useJaTokens } from "@/components/JapaneseText";
import { useLanguage } from "@/components/LanguageProvider";
import { japaneseNotes, syncAnki } from "@/lib/anki-sync-client";
import { hasJapanese } from "@/lib/ja/kana";
import { contentReading } from "@/lib/ja/tokenizer";

type SyncResponse = {
  connected: boolean;
  demo: boolean;
  username: string | null;
  collection: AnkiCollectionData;
  message: string;
};

type Grade = "again" | "good";

function shuffle<T>(items: T[]): T[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

function frontOf(note: AnkiNoteSummary): string {
  return ankiFieldText(note.fields[0]) || "(empty front)";
}

function backOf(note: AnkiNoteSummary): string {
  return ankiFieldText(note.fields[1]) || "(no back side)";
}

/** Japanese side of a card. The back repeats the front with furigana and romaji. */
function JaCard({ note, revealed, furiganaOn }: { note: AnkiNoteSummary; revealed: boolean; furiganaOn: boolean }) {
  const front = frontOf(note);
  const back = backOf(note);
  const tokens = useJaTokens(front, hasJapanese(front));
  const reading = contentReading(tokens);
  const showRuby = revealed || furiganaOn;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const hasRomaji = !reading || norm(back).includes(norm(reading.romaji));
  const text = (
    <span lang="ja" className="leading-[1.8]">
      {tokens.length
        ? tokens.map((t, i) => <JaRuby key={i} word={t.text} kana={showRuby && t.kind === "word" ? t.kana : undefined} />)
        : front}
    </span>
  );
  if (!revealed) return <p className="mt-4 whitespace-pre-wrap text-3xl font-bold text-paper sm:text-5xl">{text}</p>;
  return (
    <>
      {tokens.length > 0 && (
        <>
          <p className="mt-4 text-2xl font-bold text-paper sm:text-3xl">{text}</p>
          {reading && !hasRomaji && <p className="mt-1 text-base text-citrus/90">{reading.romaji}</p>}
        </>
      )}
      <p className="mt-4 whitespace-pre-wrap text-xl font-semibold leading-snug text-paper sm:text-2xl">{back}</p>
    </>
  );
}

export function AnkiReview() {
  const lang = useLanguage();
  const isJa = lang === "ja";
  const [furiganaOn] = useFurigana();
  const [showAll, setShowAll] = useState(false);
  const [data, setData] = useState<SyncResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [deck, setDeck] = useState<string>("all");
  const [queue, setQueue] = useState<AnkiNoteSummary[]>([]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [flipKey, setFlipKey] = useState(0);
  const [done, setDone] = useState(0);
  const [againCount, setAgainCount] = useState(0);
  const [sessionDone, setSessionDone] = useState(false);

  const load = useCallback(() => {
    startTransition(async () => {
      try {
        const json = await syncAnki<SyncResponse>(lang);
        setData(json);
        setError(null);
      } catch (e) {
        setError(e instanceof Error && e.name !== "SyntaxError" && e.name !== "TypeError" ? e.message : "Could not load cards.");
      }
    });
  }, [lang]);

  useEffect(() => {
    load();
  }, [load]);

  const live = isJa && data?.demo === false;
  const all = useMemo(() => {
    const source = data?.collection.notes ?? [];
    return live && !showAll ? japaneseNotes(source) : source;
  }, [data, live, showAll]);
  const decks = (data?.collection.decks ?? []).flatMap((d) => {
    if (!live || showAll) return [d];
    const cardCount = all.filter((n) => n.deckName === d.name).length;
    return cardCount ? [{ ...d, cardCount }] : [];
  });
  const notes = useMemo(() => {
    if (deck === "all") return all;
    return all.filter((n) => n.deckName === deck);
  }, [all, deck]);

  const startSession = useCallback(
    (source: AnkiNoteSummary[] = notes) => {
      const usable = source.filter((n) => frontOf(n));
      setQueue(shuffle(usable));
      setIndex(0);
      setRevealed(false);
      setFlipKey((k) => k + 1);
      setDone(0);
      setAgainCount(0);
      setSessionDone(usable.length === 0);
    },
    [notes]
  );

  useEffect(() => {
    if (!data) return;
    startSession(notes);
  }, [data, deck, showAll]); // eslint-disable-line react-hooks/exhaustive-deps -- restart when deck/data changes

  const current = queue[index] ?? null;
  const remaining = Math.max(queue.length - index, 0);
  const total = queue.length;

  function reveal() {
    if (!current || revealed) return;
    setRevealed(true);
    setFlipKey((k) => k + 1);
  }

  function grade(kind: Grade) {
    if (!current || !revealed) return;
    if (kind === "again") {
      setAgainCount((n) => n + 1);
      setQueue((prev) => {
        const copy = [...prev];
        const [card] = copy.splice(index, 1);
        copy.push(card);
        return copy;
      });
      setRevealed(false);
      setFlipKey((k) => k + 1);
      return;
    }

    const nextIndex = index + 1;
    setDone((n) => n + 1);
    if (nextIndex >= queue.length) {
      setSessionDone(true);
      setIndex(nextIndex);
      setRevealed(false);
      return;
    }
    setIndex(nextIndex);
    setRevealed(false);
    setFlipKey((k) => k + 1);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      // Let the language and furigana switches keep their own keyboard behavior.
      if ((e.target as HTMLElement | null)?.closest?.('[data-testid="language-toggle"], [data-testid="furigana-toggle"], header nav')) return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (!revealed) reveal();
        else grade("good");
      } else if (e.key === "1" && revealed) {
        e.preventDefault();
        grade("again");
      } else if ((e.key === "2" || e.key === "3") && revealed) {
        e.preventDefault();
        grade("good");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const progressShown = total === 0 ? 0 : Math.round((done / Math.max(total, 1)) * 100);

  return (
    <section className="mx-auto w-full max-w-5xl px-5 pb-20 pt-4 sm:px-8 sm:pt-8">
      <div className="mb-8 max-w-2xl animate-rise">
        <p className="mb-3 text-sm font-semibold uppercase tracking-[0.22em] text-citrus">
          {isJa ? "復習 · Review" : "Réviser"}
        </p>
        <h1 className="brand-display text-5xl font-extrabold text-paper sm:text-6xl">
          Flip. Recall. Again.
        </h1>
        <p className="mt-3 text-lg text-mist sm:text-xl">
          Study cards from your synced Anki decks here. Grades stay in this
          session — they do not write back to AnkiWeb yet.
        </p>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2 animate-rise-delay">
        <button
          type="button"
          onClick={() => setDeck("all")}
          className={`rounded-full border px-3 py-1.5 text-sm transition ${
            deck === "all"
              ? "border-citrus bg-citrus/15 text-citrus"
              : "border-[var(--line)] text-mist hover:text-paper"
          }`}
        >
          All decks
          <span className="ml-2 text-xs opacity-60">
            {all.length}
          </span>
        </button>
        {decks.map((d) => (
          <button
            key={d.id}
            type="button"
            onClick={() => setDeck(d.name)}
            className={`rounded-full border px-3 py-1.5 text-sm transition ${
              deck === d.name
                ? "border-citrus bg-citrus/15 text-citrus"
                : "border-[var(--line)] text-mist hover:text-paper"
            }`}
          >
            {d.name}
            <span className="ml-2 text-xs opacity-60">{d.cardCount}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={load}
          disabled={pending}
          className="ml-auto rounded-full border border-[var(--line)] px-3 py-1.5 text-sm text-mist hover:text-paper disabled:opacity-40"
        >
          {pending ? "Loading…" : "Refresh"}
        </button>
      </div>

      {isJa && (
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <FuriganaToggle />
          <span className="text-xs text-mist/60">Readings are always shown with the answer.</span>
          {live && (
            <button
              type="button"
              onClick={() => {
                setDeck("all");
                setShowAll((v) => !v);
              }}
              className="rounded-full border border-[var(--line)] px-3 py-1.5 text-xs text-mist hover:text-paper"
            >
              {showAll ? "Only Japanese cards" : "Show cards in every language"}
            </button>
          )}
        </div>
      )}

      {data?.demo && (
        <p className="mb-4 text-sm text-ember">
          <span className="mr-2 rounded-full bg-ember/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide">
            Demo data
          </span>
          {data.connected
            ? "Live sync has not finished — reviewing fallback cards."
            : "Connect AnkiWeb on the Anki tab to review your real decks."}{" "}
          {!data.connected && (
            <Link href="/decks" className="underline underline-offset-2 hover:text-paper">
              Open Anki
            </Link>
          )}
        </p>
      )}

      {error && (
        <p className="mb-4 text-sm text-ember" role="alert">
          {error}
        </p>
      )}

      <div className="mx-auto max-w-2xl animate-rise-late">
        <div className="mb-3 flex items-center justify-between gap-3 text-sm text-mist">
          <span>
            {sessionDone
              ? "Session complete"
              : total === 0
                ? "No cards"
                : `${Math.min(index + 1, total)} / ${total}`}
          </span>
          <span>
            {done} known · {againCount} again
          </span>
        </div>
        <div
          className="mb-6 h-1.5 overflow-hidden rounded-full bg-ink-3"
          role="progressbar"
          aria-valuenow={progressShown}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full bg-citrus transition-[width] duration-500 ease-out"
            style={{ width: `${sessionDone ? 100 : progressShown}%` }}
          />
        </div>

        {sessionDone || total === 0 ? (
          <div className="panel-interactive rounded-2xl px-6 py-14 text-center">
            <p className="brand-display text-3xl font-bold text-paper sm:text-4xl">
              {total === 0 ? "Nothing to review" : "Nice work"}
            </p>
            <p className="mx-auto mt-3 max-w-md text-mist">
              {total === 0
                ? live && !showAll
                  ? "No Japanese cards in your Anki decks yet. Save a word or phrase while practicing."
                  : data?.connected
                  ? "Try Refresh, or pick another deck."
                  : "Connect AnkiWeb first, then come back here."
                : `You marked ${done} card${done === 1 ? "" : "s"} known${
                    againCount ? ` · ${againCount} needed another look` : ""
                  }.`}
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              {total > 0 && (
                <button
                  type="button"
                  onClick={() => startSession()}
                  className="rounded-full bg-citrus px-5 py-3 text-base font-semibold text-ink hover:bg-citrus-dim"
                >
                  Review again
                </button>
              )}
              <Link
                href="/decks"
                className="rounded-full border border-[var(--line)] px-5 py-3 text-base text-mist hover:text-paper"
              >
                Anki decks
              </Link>
            </div>
          </div>
        ) : current ? (
          <>
            <button
              type="button"
              onClick={() => (revealed ? undefined : reveal())}
              className="group relative w-full overflow-hidden rounded-2xl border border-[var(--line)] bg-ink-2/80 px-6 py-16 text-left shadow-[0_24px_60px_-36px_rgba(0,0,0,0.9)] transition hover:border-citrus/35 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-citrus sm:px-10 sm:py-20"
              aria-live="polite"
            >
              <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(700px_280px_at_20%_0%,rgba(200,240,67,0.12),transparent_60%)]" />
              <div key={flipKey} className="review-flip relative">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-citrus">
                  {revealed ? "Back" : "Front"} · {current.deckName}
                </p>
                {isJa ? (
                  <JaCard note={current} revealed={revealed} furiganaOn={furiganaOn} />
                ) : (
                  <p className="brand-display mt-4 whitespace-pre-wrap text-balance text-3xl font-extrabold leading-tight text-paper sm:text-5xl">
                    {revealed ? backOf(current) : frontOf(current)}
                  </p>
                )}
                {!revealed && (
                  <p className="mt-8 text-sm text-mist/70">
                    Tap the card or press Space to reveal
                  </p>
                )}
                {revealed && current.tags.length > 0 && (
                  <p className="mt-6 text-xs text-mist/50">
                    {current.tags.join(" · ")}
                  </p>
                )}
              </div>
            </button>

            <div className="mt-5 flex flex-wrap gap-3">
              {!revealed ? (
                <button
                  type="button"
                  onClick={reveal}
                  className="min-w-[8rem] flex-1 rounded-full bg-citrus px-5 py-3 text-base font-semibold text-ink hover:bg-citrus-dim"
                >
                  Show answer
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => grade("again")}
                    className="min-w-[8rem] flex-1 rounded-full border border-ember/50 bg-ember/10 px-5 py-3 text-base font-semibold text-ember hover:bg-ember/20"
                  >
                    Again
                    <span className="ml-2 text-xs font-normal opacity-70">1</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => grade("good")}
                    className="min-w-[8rem] flex-1 rounded-full bg-citrus px-5 py-3 text-base font-semibold text-ink hover:bg-citrus-dim"
                  >
                    Got it
                    <span className="ml-2 text-xs font-normal opacity-70">2</span>
                  </button>
                </>
              )}
            </div>
            <p className="mt-4 text-center text-xs text-mist/50">
              {remaining} left in this pass
            </p>
          </>
        ) : null}
      </div>
    </section>
  );
}
