"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { langMeta } from "@/lib/language";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  FLASH_CARDS_EVENT,
  loadStudyCards,
  type StudyCard,
} from "@/lib/flash-cards-local";

export function FlashCardStudy() {
  const lang = useLanguage();
  const language = langMeta(lang).name;
  const [cards, setCards] = useState<StudyCard[]>([]);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [ownerLabel, setOwnerLabel] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let version = 0;
    const onChange = async () => {
      const request = ++version;
      const loaded = await loadStudyCards(lang);
      if (request !== version) return;
      setCards(loaded.cards);
      setOwnerLabel(loaded.ownerLabel);
      setIndex((i) => Math.min(i, Math.max(0, loaded.cards.length - 1)));
      setReady(true);
    };
    void onChange();
    window.addEventListener(FLASH_CARDS_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      version++;
      window.removeEventListener(FLASH_CARDS_EVENT, onChange);
      window.removeEventListener("storage", onChange);
    };
  }, [lang]);

  const card = cards[index] || null;

  const go = useCallback(
    (delta: number) => {
      if (!cards.length) return;
      setFlipped(false);
      setIndex((i) => (i + delta + cards.length) % cards.length);
    },
    [cards.length]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === "ArrowRight") {
        go(1);
      } else if (e.key === "ArrowLeft") {
        go(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  return (
    <section className="mx-auto w-full max-w-3xl px-3 pb-[max(5rem,env(safe-area-inset-bottom))] pt-2 sm:px-6 sm:pt-6">
      <div className="mb-5 max-w-2xl animate-rise">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-citrus sm:text-sm">
          Cartes
        </p>
        <h1 className="brand-display text-3xl font-extrabold text-paper sm:text-5xl">
          Flash cards
        </h1>
        <p className="mt-2 text-base leading-relaxed text-mist sm:text-lg">
          Review words you saved from writing, chat, or your notebook. {language} on the front,
          English on the back. Cards stay on this device
          {ownerLabel ? (
            <>
              {" "}
              and with <span className="text-paper">{ownerLabel}</span>
            </>
          ) : null}
          . AnkiWeb save is unchanged.
        </p>
      </div>

      {!ready ? (
        <p className="text-mist">Loading cards…</p>
      ) : !card ? (
        <div className="panel-interactive animate-rise-delay rounded-2xl p-5 sm:p-6">
          <p className="text-lg text-paper">No saved cards yet.</p>
          <p className="mt-2 text-base text-mist">
            Tap a {language} word while writing or chatting, then save it. Come back
            here to flip and review.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              href="/#practice"
              className="inline-flex min-h-11 items-center rounded-full bg-citrus px-5 py-2.5 text-sm font-semibold text-ink hover:bg-citrus-dim"
            >
              Practice writing
            </Link>
            <Link
              href="/chat"
              className="inline-flex min-h-11 items-center rounded-full border border-[var(--line)] px-5 py-2.5 text-sm text-mist hover:text-paper"
            >
              Open Parler
            </Link>
          </div>
        </div>
      ) : (
        <div className="animate-rise-delay space-y-4">
          <div className="flex items-center justify-between gap-3 text-sm text-mist">
            <span>
              {index + 1} / {cards.length}
            </span>
            <Link
              href="/decks"
              className="text-citrus underline-offset-2 hover:underline"
            >
              AnkiWeb
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            aria-pressed={flipped}
            aria-label={
              flipped
                ? `English: ${card.meaning}. Tap to show ${language}.`
                : `${language}: ${card.front}. Tap to show English.`
            }
            className="panel-interactive flex min-h-[16rem] w-full touch-manipulation flex-col items-center justify-center rounded-2xl px-4 py-8 text-center sm:min-h-[20rem] sm:px-8"
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-mist/60">
              {flipped ? "English" : language}
            </p>
            <p className="brand-display mt-3 max-w-full break-words text-3xl font-extrabold text-citrus sm:text-5xl">
              {flipped ? card.meaning : card.front}
            </p>
            {!flipped && card.pronunciation ? (
              <p className="mt-3 text-base italic text-mist sm:text-lg">
                {card.pronunciation}
              </p>
            ) : null}
            {flipped ? (
              <p className="mt-3 text-lg text-paper sm:text-xl">{card.front}</p>
            ) : null}
            {flipped && card.pronunciation ? (
              <p className="mt-1 text-sm italic text-mist/80">
                {card.pronunciation}
              </p>
            ) : null}
            <p className="mt-6 text-xs text-mist/50">Tap to flip</p>
          </button>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => go(-1)}
              className="min-h-12 flex-1 rounded-full border border-[var(--line)] px-4 py-3 text-sm font-semibold text-mist hover:text-paper"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              className="min-h-12 flex-1 rounded-full bg-citrus px-4 py-3 text-sm font-semibold text-ink hover:bg-citrus-dim"
            >
              Next card
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
