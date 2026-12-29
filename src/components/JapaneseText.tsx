"use client";

import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import { localTokens, refinedTokens, wantsRefinement } from "@/lib/ja/client-gloss";
import { furigana, hasJapanese, romajiToKana } from "@/lib/ja/kana";
import type { JaToken } from "@/lib/ja/tokenizer";

const NO_TOKENS: JaToken[] = [];

export function useJaTokens(text: string, enabled = true): JaToken[] {
  const [refined, setRefined] = useState<{ text: string; tokens: JaToken[] } | null>(null);
  useEffect(() => {
    if (!enabled || !wantsRefinement(text)) return;
    let live = true;
    void refinedTokens(text).then((tokens) => {
      if (live) setRefined({ text, tokens });
    });
    return () => {
      live = false;
    };
  }, [text, enabled]);
  if (!enabled) return NO_TOKENS;
  return refined?.text === text ? refined.tokens : localTokens(text);
}

export function JaRuby({ word, kana }: { word: string; kana?: string }) {
  const parts = furigana(word, kana || "");
  return (
    <>
      {parts.map((p, i) =>
        p.rt ? (
          <ruby key={i} className="ja-ruby">
            {p.base}
            <rt>{p.rt}</rt>
          </ruby>
        ) : (
          <Fragment key={i}>{p.base}</Fragment>
        )
      )}
    </>
  );
}

/* ---------- shared on/off preferences ---------- */

const EVENT = "lune-ja-pref";
function subscribe(fn: () => void) {
  window.addEventListener(EVENT, fn);
  window.addEventListener("storage", fn);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener("storage", fn);
  };
}

function usePref(key: string, fallback: boolean): [boolean, (on: boolean) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => {
      try {
        const v = localStorage.getItem(key);
        return v === null ? fallback : v === "1";
      } catch {
        return fallback;
      }
    },
    () => fallback
  );
  const set = (on: boolean) => {
    try {
      localStorage.setItem(key, on ? "1" : "0");
    } catch {
      // private mode
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [value, set];
}

export const useFurigana = () => usePref("lune_ja_furigana", true);

const pill = (on: boolean) =>
  `inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition select-none ${
    on ? "border-citrus/50 bg-citrus/15 text-citrus" : "border-[var(--line)] bg-ink/40 text-mist hover:text-paper"
  }`;

export function FuriganaToggle() {
  const [on, set] = useFurigana();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      data-testid="furigana-toggle"
      onClick={() => set(!on)}
      className={pill(on)}
    >
      <span lang="ja" className="hidden sm:inline">ふりがな</span> Furigana: {on ? "On" : "Off"}
    </button>
  );
}

/* ---------- optional romaji → kana typing ---------- */

const useKanaTyping = () => usePref("lune_ja_kana_typing", false);

export function KanaTypingToggle({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  const [on, set] = useKanaTyping();
  return (
    <div className={`flex shrink-0 flex-wrap items-center gap-2 ${className}`}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        data-testid="kana-typing-toggle"
        onClick={() => set(!on)}
        className={compact ? `${pill(on)} !min-h-7 !px-2.5 !py-1 !text-[11px]` : pill(on)}
      >
        Romaji → <span lang="ja">かな</span>: {on ? "On" : "Off"}
      </button>
      <p className={`text-[11px] text-mist/55 ${compact ? "hidden sm:block" : ""}`}>
        {on
          ? "Typing ka becomes か. Use ha and wo for the particles は and を, and turn this off to write English."
          : "Write in Japanese, romaji or English. Turn this on to type kana without a Japanese keyboard."}
      </p>
    </div>
  );
}

function convertChunk(chunk: string, finished: boolean): string {
  const lower = chunk.toLowerCase();
  // Hold a trailing "nn" until we know whether a vowel follows (konnichiwa).
  if (!finished && lower.endsWith("nn")) return (romajiToKana(lower.slice(0, -2)) || "") + "nn";
  return romajiToKana(lower, { partial: !finished }) || chunk;
}

/** Returns a converter for text fields. Text from an IME is never touched. */
export function useKanaInput(enabled: boolean) {
  const [on] = useKanaTyping();
  const active = enabled && on;
  return {
    active,
    convert(e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>): string {
      const value = e.target.value;
      const native = e.nativeEvent as InputEvent;
      if (!active || native.isComposing || native.inputType !== "insertText") return value;
      if (native.data && hasJapanese(native.data)) return value;
      const punct: Record<string, string> = { ".": "。", ",": "、", "?": "？", "!": "！", " ": "" };
      return value
        .replace(/([A-Za-z']+)([ .?!,\n]?)/g, (_, whole: string, end: string, at: number) => {
          return convertChunk(whole, Boolean(end) || at + whole.length < value.length) + (punct[end] ?? end);
        })
        .replace(/([ぁ-ゖー。、？！])([ .?!,])/g, (_, c: string, e: string) => c + punct[e])
        .replace(/(こんにち|こんばん)わ/g, "$1は");
    },
    /** Finish a dangling syllable before sending. */
    finish(value: string): string {
      return active ? value.replace(/(^|[\u3041-\u3096])([A-Za-z']+)$/, (_m, before, c) => before + convertChunk(c, true)) : value;
    },
  };
}

/** Read-only Japanese with furigana, honoring the shared toggle. */
export function JaText({ text }: { text: string }) {
  const [on] = useFurigana();
  const show = on && hasJapanese(text);
  const tokens = useJaTokens(text, show);
  if (!show) return <span lang="ja">{text}</span>;
  return (
    <span lang="ja" className="leading-[2.1]">
      {tokens.map((t, i) => (
        <JaRuby key={i} word={t.text} kana={t.kind === "word" ? t.kana : undefined} />
      ))}
    </span>
  );
}
