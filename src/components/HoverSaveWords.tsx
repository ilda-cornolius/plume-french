"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnkiSaveDeckPicker } from "@/components/AnkiSaveDeckPicker";
import { HearFrench } from "@/components/HearFrench";
import { readAnkiSaveDeck } from "@/lib/anki-save-deck";
import { normalizeSay } from "@/lib/fr-gloss";
import { rememberFlashCards } from "@/lib/flash-cards-local";
import { useLanguage } from "@/components/LanguageProvider";
import { JaRuby, useFurigana, useJaTokens } from "@/components/JapaneseText";
import { DEFAULT_LANG, langKey, langMeta, quoteIn, withLang, type Lang } from "@/lib/language";
import { refinedTokens } from "@/lib/ja/client-gloss";
import type { JaToken } from "@/lib/ja/tokenizer";

type WordInfo = { en: string; ipa: string };

/** Keep closing punctuation on the same line and baseline as the word before it. */
function attachPunctuation(tokens: JaToken[]): (JaToken & { tail?: string })[] {
  const out: (JaToken & { tail?: string })[] = tokens.map((t) => ({ ...t }));
  out.forEach((t, i) => {
    const prev = out[i - 1];
    const m = t.kind === "other" && prev?.kind === "word" ? t.text.match(/^[。、．，？！?!.,」』）)…・]+/) : null;
    if (!m) return;
    prev.tail = m[0];
    t.text = t.text.slice(m[0].length);
  });
  return out;
}

const JA_UNKNOWN = "Not in the built-in dictionary";

const jaInfo = (t?: JaToken): WordInfo => ({
  en: t?.en || "",
  ipa: [t?.kana && t.kana !== t.text ? t.kana : "", t?.romaji].filter(Boolean).join(" · "),
});

type Props = {
  text: string;
  className?: string;
  /** FL-12: show English under each French word */
  glossEnabled?: boolean;
  /** FL-13/15: show English sound-alike under words / in hover popup */
  pronunciationEnabled?: boolean;
  /**
   * Contrast for under-word gloss/say-it lines.
   * Use `on-light` on citrus/user bubbles; `on-dark` on ink panels (default).
   */
  tone?: "on-dark" | "on-light";
  onSaved?: (word: string, message: string) => void;
  onError?: (message: string) => void;
};

type Token =
  | { type: "word"; value: string }
  | { type: "other"; value: string };

export function tokenizeForHover(text: string): Token[] {
  const tokens: Token[] = [];
  const re = /[\p{L}\p{M}\p{N}'’\-]+|[^\p{L}\p{M}\p{N}'’\-]+/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const value = m[0];
    if (/^[\p{L}\p{M}\p{N}'’\-]+$/u.test(value)) {
      tokens.push({ type: "word", value });
    } else {
      tokens.push({ type: "other", value });
    }
  }
  return tokens;
}

function isSaveableWord(w: string): boolean {
  const clean = w.replace(/['’\-]/g, "");
  if (clean.length < 2) return false;
  if (/^\d+$/.test(clean)) return false;
  return true;
}

const CARD_EST_W = 220;
const CARD_EST_H = 390;
const CARD_GAP = 8;
const CARD_MARGIN = 12;

/** Keep the hover card fully in the viewport, preferring the side with room. */
function computeCardPosition(
  anchor: DOMRect,
  cardW: number,
  cardH: number
): { left: number; top: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const spaceAbove = anchor.top - CARD_MARGIN;
  const spaceBelow = vh - anchor.bottom - CARD_MARGIN;
  const fitsAbove = spaceAbove >= cardH + CARD_GAP;
  const fitsBelow = spaceBelow >= cardH + CARD_GAP;
  // Prefer above the word so the card stays clear of vocabulary boxes below.
  const placeAbove = fitsAbove || (!fitsBelow && spaceAbove >= spaceBelow);
  let top = placeAbove
    ? anchor.top - CARD_GAP - cardH
    : anchor.bottom + CARD_GAP;
  const maxTop = Math.max(CARD_MARGIN, vh - cardH - CARD_MARGIN);
  top = Math.min(Math.max(CARD_MARGIN, top), maxTop);
  let left = anchor.left + anchor.width / 2 - cardW / 2;
  const maxLeft = Math.max(CARD_MARGIN, vw - cardW - CARD_MARGIN);
  left = Math.min(Math.max(CARD_MARGIN, left), maxLeft);
  return { left, top };
}

/** Bump when gloss/pronunciation format changes so stale cache is dropped. */
const CACHE_VERSION = "gloss-v3";
const infoCache = new Map<string, WordInfo>();

function cacheKey(word: string): string {
  return `${CACHE_VERSION}:${word.toLowerCase()}`;
}

function readCache(word: string): WordInfo | undefined {
  const hit = infoCache.get(cacheKey(word));
  if (!hit) return undefined;
  const say = normalizeSay(hit.ipa);
  if (hit.ipa && !say) {
    infoCache.delete(cacheKey(word));
    return undefined;
  }
  return say === hit.ipa ? hit : { ...hit, ipa: say };
}

async function fetchWordInfo(
  words: string[],
  context: string
): Promise<Record<string, WordInfo>> {
  const missing = words.filter((w) => !readCache(w));
  const fromCache: Record<string, WordInfo> = {};
  for (const w of words) {
    const c = readCache(w);
    if (c) fromCache[w] = c;
  }
  if (!missing.length) return fromCache;

  const res = await fetch("/api/gloss", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      words: [...new Set(missing)],
      context: context.slice(0, 400),
    }),
  });
  if (!res.ok) {
    throw new Error("Gloss lookup failed");
  }
  const data = await res.json();
  const next: Record<string, WordInfo> = { ...fromCache };

  const glosses = (data.glosses || {}) as Record<string, string>;
  const pronunciations = (data.pronunciations || {}) as Record<string, string>;
  const info = (data.info || {}) as Record<string, WordInfo>;

  for (const w of missing) {
    const fromInfo = info[w] || info[w.toLowerCase()];
    const en =
      (fromInfo && fromInfo.en) ||
      glosses[w] ||
      glosses[w.toLowerCase()] ||
      "…";
    const raw =
      (fromInfo && fromInfo.ipa) ||
      pronunciations[w] ||
      pronunciations[w.toLowerCase()] ||
      "";
    const entry = {
      en: String(en).trim(),
      ipa: normalizeSay(String(raw)),
    };
    infoCache.set(cacheKey(w), entry);
    next[w] = entry;
  }
  return next;
}

/**
 * FL-9/12/13/15: hover save; EN under FR; English sound-alike pronunciation.
 */
export function HoverSaveWords({
  text,
  className,
  glossEnabled = false,
  pronunciationEnabled = false,
  tone = "on-dark",
  onSaved,
  onError,
}: Props) {
  const lang = useLanguage();
  const isJa = lang === "ja";
  const jaTokens = useJaTokens(text, isJa);
  const [furiganaOn] = useFurigana();
  const jaCells = useMemo(() => attachPunctuation(jaTokens), [jaTokens]);
  const showRuby = isJa && furiganaOn;
  const glossClass =
    tone === "on-light" ? "text-ink/65" : "text-mist/80";
  const sayClass =
    tone === "on-light" ? "text-ink/50" : "text-mist/55";
  const hoverBg =
    tone === "on-light" ? "hover:bg-ink/10" : "hover:bg-citrus/15";
  const [active, setActive] = useState<{
    word: string;
    en: string;
    ipa: string;
    lemma?: string;
  } | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [infos, setInfos] = useState<Record<string, WordInfo>>({});
  const [loading, setLoading] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchorEl = useRef<HTMLElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const tokens = isJa ? [] : tokenizeForHover(text);
  const words = tokens
    .filter((t): t is { type: "word"; value: string } => t.type === "word")
    .map((t) => t.value)
    .filter(isSaveableWord);

  useEffect(() => {
    if ((!glossEnabled && !pronunciationEnabled) || words.length === 0) return;
    let cancelled = false;
    setLoading(true);
    fetchWordInfo(words, text)
      .then((map) => {
        if (!cancelled) setInfos((prev) => ({ ...prev, ...map }));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glossEnabled, pronunciationEnabled, text]);

  const infoOf = useCallback(
    (word: string): WordInfo => {
      return (
        infos[word] ||
        infoCache.get(word.toLowerCase()) || {
          en: loading ? "…" : "",
          ipa: "",
        }
      );
    },
    [infos, loading]
  );

  const clearHide = () => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  };

  const scheduleHide = () => {
    clearHide();
    hideTimer.current = setTimeout(() => setActive(null), 280);
  };

  useEffect(() => () => clearHide(), []);

  // Close save popup on outside pointer / Escape so it can't block the chat box
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActive(null);
    };
    const onPointer = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('[role="dialog"]')) return;
      if (t?.closest?.("button[aria-label]")) return;
      setActive(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, [active]);

  const repositionCard = useCallback(() => {
    const el = anchorEl.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    const card = cardRef.current;
    setCoords(
      computeCardPosition(
        rect,
        card?.offsetWidth || CARD_EST_W,
        card?.offsetHeight || CARD_EST_H
      )
    );
  }, []);

  useLayoutEffect(() => {
    if (!active) {
      setCoords(null);
      return;
    }
    repositionCard();
  }, [active, repositionCard]);

  useEffect(() => {
    if (!active) return;
    const onMove = () => repositionCard();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    const card = cardRef.current;
    const observer =
      card && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => repositionCard())
        : null;
    if (card && observer) observer.observe(card);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
      observer?.disconnect();
    };
  }, [active, repositionCard]);

  const openWord = async (word: string, el: HTMLElement) => {
    clearHide();
    anchorEl.current = el;
    let info = infoOf(word);
    setActive({
      word,
      en: info.en || "…",
      ipa: info.ipa || "",
    });
    repositionCard();

    // Hover card always needs meaning + pronunciation (toggles only control under-word lines)
    try {
      const map = await fetchWordInfo([word], text);
      info = map[word] || info;
      setInfos((prev) => ({ ...prev, ...map }));
      setActive((cur) =>
        cur && cur.word === word
          ? {
              ...cur,
              en: info.en || cur.en || "…",
              ipa: info.ipa || cur.ipa || "",
            }
          : cur
      );
    } catch {
      // ignore — card still shows cached / placeholder values
    }
  };

  const openJaWord = async (t: JaToken, index: number, el: HTMLElement) => {
    clearHide();
    anchorEl.current = el;
    const show = (tok: JaToken) => {
      const info = jaInfo(tok);
      return { word: tok.text, en: info.en || JA_UNKNOWN, ipa: info.ipa, lemma: tok.lemma };
    };
    setActive(show(t));
    repositionCard();
    if (t.en) return;
    const start = jaTokens.slice(0, index).reduce((n, x) => n + x.text.length, 0);
    let offset = 0;
    const hit = (await refinedTokens(text)).find((x) => {
      offset += x.text.length;
      return offset > start && x.kind === "word" && x.en;
    });
    if (hit) setActive((cur) => (cur && (cur.word === t.text || cur.word === hit.text) ? show(hit) : cur));
  };

  const saveWord = useCallback(
    async (word: string, en: string, ipa: string) => {
      if (busy) return;
      setBusy(true);
      setFlash(null);
      let meaning = isJa
        ? en === JA_UNKNOWN ? "" : en
        : en && en !== "…" ? en : infoOf(word).en;
      let pron = isJa ? ipa : ipa || infoOf(word).ipa;
      if (!isJa && (!meaning || meaning === "…" || !pron)) {
        try {
          const map = await fetchWordInfo([word], text);
          const info = map[word];
          if (info) {
            setInfos((prev) => ({ ...prev, ...map }));
            if (info.en && info.en !== "…") meaning = info.en;
            if (info.ipa) pron = info.ipa;
          }
        } catch {
          // keep whatever the popup already has
        }
      }
      const studyMeaning =
        meaning && meaning !== "…" ? meaning : "English meaning";
      try {
        await rememberFlashCards([
          {
            front: word,
            meaning: studyMeaning,
            pronunciation: pron || "",
            source: "hover",
          },
        ], lang);
      } catch {
        // Device study still works if remember throws unexpectedly
      }

      try {
        const res = await fetch(withLang("/api/anki/add-notes", lang), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            deckName: readAnkiSaveDeck(lang),
            cards: [
              {
                front: word,
                back: isJa ? [
                  meaning || "English meaning",
                  pron,
                  active?.lemma && active.lemma !== word ? `Dictionary form: ${active.lemma}` : "",
                  `Context: ${quoteIn(text.slice(0, 200), lang)}`,
                ].filter(Boolean).join("\n") : [
                  meaning && meaning !== "…" ? meaning : "English meaning",
                  pron ? `Pronunciation: ${pron}` : "",
                  "",
                  `Context: « ${text.slice(0, 200)} »`,
                ]
                  .filter(Boolean)
                  .join("\n"),
                tags: isJa ? [...langMeta(lang).ankiTags, "hover", "word"] : ["lune", "chat", "hover", "gloss", "ipa"],
              },
            ],
          }),
        });
        const data = await res.json();
        const studyNote = `Saved ${quoteIn(word, lang)} for flash cards in Lune.`;
        if (!res.ok) {
          const ankiMsg = data.needsConnect
            ? "Connect AnkiWeb on the Anki page to also add it there."
            : data.error || "Could not save to Anki";
          const msg = `${studyNote} ${ankiMsg}`;
          if (onError) onError(msg);
          else if (onSaved) onSaved(word, msg);
          else setFlash(msg);
          setActive(null);
          return;
        }
        const msg =
          data.message ||
          `Saved ${quoteIn(word, lang)}${meaning && meaning !== "…" ? ` → ${meaning}` : ""}${pron ? ` ${pron}` : ""}`;
        const combined = `${msg} Ready to study in Lune.`;
        onSaved?.(word, combined);
        if (!onSaved) setFlash(combined);
        setActive(null);
      } catch {
        const msg = `Saved ${quoteIn(word, lang)} for flash cards in Lune. Could not reach Anki upload.`;
        if (onError) onError(msg);
        else if (onSaved) onSaved(word, msg);
        else setFlash(msg);
        setActive(null);
      } finally {
        setBusy(false);
        setTimeout(() => setFlash(null), 4500);
      }
    },
    [active, busy, infoOf, isJa, lang, onError, onSaved, text]
  );

  return (
    <span className={className} lang={isJa ? "ja" : undefined} data-ja-words={isJa ? "" : undefined}>
      {jaCells.map((t, i) =>
        t.kind === "word" ? (
          <button
            key={`${i}-${t.text}`}
            type="button"
            tabIndex={-1}
            className={`inline-flex min-h-9 flex-col items-center justify-end rounded-sm align-bottom transition touch-manipulation ${hoverBg} focus:outline-none focus-visible:ring-1 focus-visible:ring-citrus/50 ${
              glossEnabled || pronunciationEnabled ? "mx-0.5 px-0.5 py-0.5" : "px-px"
            }`}
            onMouseEnter={(e) => {
              if (window.matchMedia("(hover: hover)").matches) {
                void openJaWord(t, i, e.currentTarget);
              }
            }}
            onMouseLeave={() => {
              if (window.matchMedia("(hover: hover)").matches) scheduleHide();
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void openJaWord(t, i, e.currentTarget);
            }}
            aria-label={`${t.text}${t.romaji ? ` (${t.romaji})` : ""}${t.en ? `: ${t.en}` : ""}. Meaning, reading, save to Anki`}
          >
            <span
              className={`leading-snug ${showRuby ? "pt-[0.7em]" : ""} ${
                glossEnabled || pronunciationEnabled || t.cls === "f"
                  ? ""
                  : `underline decoration-dotted underline-offset-4 ${tone === "on-light" ? "decoration-ink/40" : "decoration-citrus/50"}`
              }`}
            >
              {showRuby ? <JaRuby word={t.text} kana={t.kana} /> : t.text}
              {t.tail}
            </span>
            {pronunciationEnabled && (
              <span lang="en" className={`max-w-[9rem] truncate text-center text-[11px] font-normal leading-tight ${tone === "on-light" ? "text-ink/70" : "text-citrus/70"}`}>
                {t.romaji || "\u00a0"}
              </span>
            )}
            {glossEnabled && (
              <span lang="en" className={`mt-0.5 max-w-[8.5rem] truncate text-center text-[11px] font-normal leading-tight ${glossClass} ${t.cls === "f" ? "opacity-75" : ""}`}>
                {t.en || "·"}
              </span>
            )}
          </button>
        ) : (glossEnabled || pronunciationEnabled) && !t.text.includes("\n") ? (
          jaCells[i].text && (
            <span key={`${i}-o`} className="inline-flex flex-col whitespace-pre py-0.5 align-bottom">
              <span className="leading-snug">{jaCells[i].text}</span>
              {pronunciationEnabled && <span aria-hidden className="text-[11px] leading-tight">{"\u00a0"}</span>}
              {glossEnabled && <span aria-hidden className="mt-0.5 text-[11px] leading-tight">{"\u00a0"}</span>}
            </span>
          )
        ) : (
          <span key={`${i}-o`} className="whitespace-pre-line">{t.text}</span>
        )
      )}
      {tokens.map((t, i) =>
        t.type === "word" && isSaveableWord(t.value) ? (
          <button
            key={`${i}-${t.value}`}
            type="button"
            tabIndex={-1}
            className={`inline-flex min-h-9 min-w-[1.75rem] flex-col items-center justify-center rounded-sm px-0.5 align-baseline transition touch-manipulation ${hoverBg} focus:outline-none focus-visible:ring-1 focus-visible:ring-citrus/50 ${
              glossEnabled || pronunciationEnabled ? "mx-0.5 py-0.5" : ""
            }`}
            onMouseEnter={(e) => {
              if (window.matchMedia("(hover: hover)").matches) {
                void openWord(t.value, e.currentTarget);
              }
            }}
            onMouseLeave={() => {
              if (window.matchMedia("(hover: hover)").matches) scheduleHide();
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void openWord(t.value, e.currentTarget);
            }}
            aria-label={`${t.value}${infoOf(t.value).en ? `: ${infoOf(t.value).en}` : ""}${infoOf(t.value).ipa ? ` (${infoOf(t.value).ipa})` : ""}. Meaning, hear pronunciation, save to Anki and flash cards`}
          >
            <span
              className={`leading-tight ${
                glossEnabled || pronunciationEnabled
                  ? ""
                  : "underline decoration-dotted decoration-citrus/50 underline-offset-2"
              }`}
            >
              {t.value}
            </span>
            {glossEnabled && (
              <span
                className={`mt-0.5 max-w-[7.5rem] truncate text-center text-[10px] font-normal leading-tight ${glossClass}`}
              >
                {infoOf(t.value).en || (loading ? "…" : "·")}
              </span>
            )}
            {pronunciationEnabled && infoOf(t.value).ipa ? (
              <span
                className={`max-w-[8rem] truncate text-center text-[9px] font-normal italic leading-tight ${sayClass}`}
              >
                {infoOf(t.value).ipa}
              </span>
            ) : null}
          </button>
        ) : (glossEnabled || pronunciationEnabled) &&
          t.type === "other" &&
          /^\s+$/.test(t.value) ? (
          <span key={`${i}-o`} className="inline-block w-1.5" />
        ) : (
          <span key={`${i}-o`}>{t.value}</span>
        )
      )}

      {active &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={cardRef}
            role="dialog"
            aria-label={`Save ${active.word} to Anki and flash cards`}
            className="pointer-events-auto fixed z-[400] max-w-[min(20rem,calc(100vw-1.5rem))] rounded-xl border border-[var(--line)] bg-ink px-3 py-2 shadow-glow"
            style={{
              left: coords?.left ?? 0,
              top: coords?.top ?? 0,
              zIndex: 400,
              visibility: coords ? "visible" : "hidden",
            }}
            onMouseEnter={clearHide}
            onMouseLeave={scheduleHide}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="relative mb-0.5 flex items-start justify-center">
              <p lang={isJa ? "ja" : undefined} className={`text-center font-semibold text-paper ${isJa ? "px-6 text-xl" : "text-sm"}`}>
                {active.word}
              </p>
              <button
                type="button"
                aria-label="Close"
                className="absolute -right-1 -top-1 min-h-8 min-w-8 rounded-full text-mist/60 hover:text-paper"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setActive(null);
                }}
              >
                ×
              </button>
            </div>
            <div className="mb-1.5 mt-1 space-y-0.5 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-mist/50">
                Meaning
              </p>
              <p className="text-xs text-mist">
                {active.en && active.en !== "…"
                  ? active.en
                  : infoOf(active.word).en || "…"}
              </p>
              <p className="pt-1 text-[10px] font-semibold uppercase tracking-wide text-mist/50">
                {isJa ? "Reading" : "Pronunciation"}
              </p>
              <p className={isJa ? "text-xs text-citrus/90" : "text-[11px] italic text-citrus/90"}>
                {active.ipa || infoOf(active.word).ipa || "…"}
              </p>
              {!isJa && (<div className="flex justify-center pt-2">
                <HearFrench text={active.word} label="Hear" compact />
              </div>)}
              {isJa && active.lemma && active.lemma !== active.word && active.en !== JA_UNKNOWN && (
                <p className="pt-1 text-[11px] text-mist/70">
                  Dictionary form: <span lang="ja" className="text-paper">{active.lemma}</span>
                </p>
              )}
            </div>
            <AnkiSaveDeckPicker compact className="mb-2 text-left" />
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                saveWord(
                  active.word,
                  active.en || infoOf(active.word).en,
                  active.ipa || infoOf(active.word).ipa
                )
              }
              className="min-h-10 w-full whitespace-nowrap rounded-full bg-citrus px-3 py-2 text-xs font-semibold text-ink hover:bg-citrus-dim disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save to Anki"}
            </button>
            <p className="mt-1.5 text-center text-[10px] leading-snug text-mist/55">
              Also kept as a flash card in Lune.
            </p>
          </div>,
          document.body
        )}

      {flash && (
        <span
          className="mt-2 block max-w-full break-words text-xs font-normal text-mist/80"
          role="status"
        >
          {flash}{" "}
          <Link
            href="/cards"
            className="font-semibold text-citrus underline-offset-2 hover:underline"
          >
            Study cards
          </Link>
        </span>
      )}
    </span>
  );
}

export const GLOSS_TOGGLE_KEY = "plume_gloss_en";
export const PRONUNCIATION_TOGGLE_KEY = "plume_pronunciation";

export function readGlossEnabled(lang: Lang = DEFAULT_LANG): boolean {
  if (typeof window === "undefined") return true;
  try {
    const v = localStorage.getItem(langKey(langKey(GLOSS_TOGGLE_KEY, lang), lang));
    if (v === null) return true;
    return v === "1" || v === "true";
  } catch {
    return true;
  }
}

export function writeGlossEnabled(on: boolean, lang: Lang = DEFAULT_LANG) {
  try {
    localStorage.setItem(langKey(GLOSS_TOGGLE_KEY, lang), on ? "1" : "0");
  } catch {
    // ignore
  }
}

export function readPronunciationEnabled(lang: Lang = DEFAULT_LANG): boolean {
  if (typeof window === "undefined") return true;
  try {
    const v = localStorage.getItem(langKey(langKey(PRONUNCIATION_TOGGLE_KEY, lang), lang));
    if (v === null) return true;
    return v === "1" || v === "true";
  } catch {
    return true;
  }
}

export function writePronunciationEnabled(on: boolean, lang: Lang = DEFAULT_LANG) {
  try {
    localStorage.setItem(langKey(PRONUNCIATION_TOGGLE_KEY, lang), on ? "1" : "0");
  } catch {
    // ignore
  }
}
