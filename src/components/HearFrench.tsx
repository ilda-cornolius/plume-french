"use client";

import { useState } from "react";
import {
  playFrenchSpeech,
  SPEAK_FAIL_MESSAGE,
  unlockFrenchAudio,
} from "@/lib/speak-french";

type Props = {
  text: string;
  label?: string;
  compact?: boolean;
  tone?: "on-dark" | "on-light";
  className?: string;
};

export function HearFrench({
  text,
  label = "Hear",
  compact = false,
  tone = "on-dark",
  className,
}: Props) {
  const [state, setState] = useState<"idle" | "playing" | "played" | "error">(
    "idle"
  );
  const [message, setMessage] = useState<string | null>(null);
  const light = tone === "on-light";

  const play = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setState("playing");
    setMessage(null);
    const result = await playFrenchSpeech(trimmed);
    if (result.ok) {
      setState("played");
      setMessage("Played");
      window.setTimeout(() => {
        setState((cur) => (cur === "played" ? "idle" : cur));
        setMessage((cur) => (cur === "Played" ? null : cur));
      }, 1800);
      return;
    }
    setState("error");
    setMessage(result.message || SPEAK_FAIL_MESSAGE);
  };

  return (
    <div className={className}>
      <button
        type="button"
        data-testid="hear-french"
        data-speech-state={state}
        aria-label={`${label}: ${text}`}
        disabled={state === "playing" || !text.trim()}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          unlockFrenchAudio();
          void play();
        }}
        className={`inline-flex min-h-9 items-center justify-center rounded-full px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
          light
            ? "border border-ink/20 bg-ink/10 text-ink hover:bg-ink/15"
            : "border border-citrus/40 bg-citrus/10 text-citrus hover:bg-citrus/20"
        } ${compact ? "min-h-8 px-2.5 text-[11px]" : ""}`}
      >
        {state === "playing" ? "Playing…" : label}
      </button>
      {state === "error" && message ? (
        <div className="mt-1.5 space-y-1" role="alert">
          <p className={`text-[11px] leading-snug ${light ? "text-ink/80" : "text-ember"}`}>
            {message}
          </p>
          <button
            type="button"
            data-testid="hear-french-retry"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              unlockFrenchAudio();
              void play();
            }}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              light
                ? "border-ink/25 text-ink"
                : "border-ember/40 text-ember"
            }`}
          >
            Retry
          </button>
        </div>
      ) : message && state === "played" ? (
        <p
          className={`mt-1 text-[11px] ${light ? "text-ink/70" : "text-mist/80"}`}
          role="status"
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}
