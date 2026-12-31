"use client";

import { useEffect, useState } from "react";
import { HoverSaveWords } from "@/components/HoverSaveWords";
import { useLanguage } from "@/components/LanguageProvider";
import { glossSuggestion, type WordTipIssue } from "@/lib/word-tips";
import type { LessonWord } from "@/lib/lessons";

const typeLabel: Record<string, string> = {
  intent: "Intent",
  grammar: "Grammar",
  gender: "Gender",
  spelling: "Spelling",
  vocabulary: "Vocabulary",
  style: "Style",
  other: "Note",
};

type Props = {
  issues: WordTipIssue[];
  heading?: string;
  headingId?: string;
  glossOn: boolean;
  pronOn: boolean;
  onSaved?: (message: string) => void;
  onError?: (message: string) => void;
};

function WordRows({
  words,
  glossOn,
  pronOn,
  onSaved,
  onError,
}: {
  words: LessonWord[];
  glossOn: boolean;
  pronOn: boolean;
  onSaved?: (message: string) => void;
  onError?: (message: string) => void;
}) {
  if (!words.length) return null;
  return (
    <ul className="mt-3 space-y-2" data-testid="word-tip-rows">
      {words.map((item, i) => (
        <li
          key={`${item.word}-${i}`}
          className="grid grid-cols-1 gap-1 rounded-lg border border-[var(--line)] px-3 py-2 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)] sm:items-baseline sm:gap-3"
        >
          <p className="text-base font-semibold text-paper">
            <HoverSaveWords
              text={item.word}
              glossEnabled={false}
              pronunciationEnabled={false}
              onSaved={(_w, msg) => onSaved?.(msg)}
              onError={(msg) => onError?.(msg)}
            />
          </p>
          <p className="text-sm text-mist">
            <span className="mr-2 text-[10px] font-semibold uppercase tracking-wide text-mist/50">
              Meaning
            </span>
            {glossOn ? item.meaning || "—" : "Hidden"}
          </p>
          <p className="text-sm italic text-citrus/90">
            <span className="mr-2 not-italic text-[10px] font-semibold uppercase tracking-wide text-mist/50">
              Say
            </span>
            {pronOn ? item.pronunciation || "—" : "Hidden"}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function WordTipsList({
  issues,
  heading = "Word tips",
  headingId = "word-tips-heading",
  glossOn,
  pronOn,
  onSaved,
  onError,
}: Props) {
  const lang = useLanguage();
  const [rows, setRows] = useState<Record<number, LessonWord[]>>({});

  const issueKey = issues
    .map((issue) => `${issue.type}|${issue.original}|${issue.suggestion}`)
    .join("\n");

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      issues.map(async (issue, i) => {
        const words = await glossSuggestion(issue.suggestion || issue.original, lang);
        return [i, words] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      setRows(Object.fromEntries(entries));
    });
    return () => {
      cancelled = true;
    };
    // issues is represented by issueKey so parent re-renders do not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issueKey, lang]);

  if (!issues.length) return null;

  return (
    <section aria-labelledby={headingId} data-testid="word-tips">
      <h3
        id={headingId}
        className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-mist"
      >
        {heading}
      </h3>
      <ul className="space-y-3">
        {issues.map((issue, i) => (
          <li
            key={`word-${issue.original}-${i}`}
            className="panel-interactive rounded-xl px-4 py-3"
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
            <WordRows
              words={rows[i] || []}
              glossOn={glossOn}
              pronOn={pronOn}
              onSaved={onSaved}
              onError={onError}
            />
            <p className="mt-2 text-sm leading-relaxed text-mist">
              {issue.explanation}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
