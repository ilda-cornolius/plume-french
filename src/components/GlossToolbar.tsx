"use client";

import { FuriganaToggle } from "@/components/JapaneseText";
import { useLanguage } from "@/components/LanguageProvider";
import { GlossToggle } from "@/components/GlossToggle";
import { PronunciationToggle } from "@/components/PronunciationToggle";

type Props = {
  glossOn: boolean;
  pronOn: boolean;
  onGlossChange: (on: boolean) => void;
  onPronChange: (on: boolean) => void;
  /** Optional short context line (defaults to shared tip). */
  hint?: string | null;
  hintClassName?: string;
  className?: string;
  glossOnLabel?: string;
  glossOffLabel?: string;
  pronOnLabel?: string;
  pronOffLabel?: string;
};

/**
 * Shared EN + Pronunciation controls used on Écrire and Parler
 * so both match the main-page phonetic/definition UX.
 */
export function GlossToolbar({
  glossOn,
  pronOn,
  onGlossChange,
  onPronChange,
  hint,
  hintClassName,
  className,
  glossOnLabel,
  glossOffLabel,
  pronOnLabel,
  pronOffLabel,
}: Props) {
  const isJa = useLanguage() === "ja";
  const tip =
    hint === null
      ? null
      : hint ??
        (isJa
          ? "Hover or tap any word for its meaning, reading and dictionary form"
          : pronOn
          ? "Under-word say-it on · hover any word to hear it, see the meaning, and save"
          : "Under-word say-it off · hover still lets you hear the word and see the meaning");

  return (
    <div
      className={`flex flex-wrap items-center gap-2 ${isJa ? "max-sm:gap-1.5 max-sm:[&>button]:gap-1 max-sm:[&>button]:px-2" : ""} ${className || ""}`}
      data-testid="gloss-toolbar"
    >
      <GlossToggle
        enabled={glossOn}
        onChange={onGlossChange}
        onLabel={glossOnLabel ?? (isJa ? "EN under JA: On" : undefined)}
        offLabel={glossOffLabel ?? (isJa ? "EN under JA: Off" : undefined)}
      />
      <PronunciationToggle
        enabled={pronOn}
        onChange={onPronChange}
        onLabel={isJa ? "Romaji: On" : pronOnLabel}
        offLabel={isJa ? "Romaji: Off" : pronOffLabel}
      />
      {isJa && <FuriganaToggle />}
      {tip ? (
        <p className={`text-[11px] text-mist/45 ${hintClassName || ""}`.trim()}>
          {tip}
        </p>
      ) : null}
    </div>
  );
}
