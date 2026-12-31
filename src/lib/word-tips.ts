import { localTokens } from "@/lib/ja/client-gloss";
import type { LessonWord } from "@/lib/lessons";
import type { Lang } from "@/lib/language";

function frenchWords(text: string): string[] {
  return text.match(/[\p{L}\p{M}\p{N}'’-]+/gu) || [];
}

export type WordTipIssue = {
  type: string;
  original: string;
  suggestion: string;
  explanation: string;
};

export function isWordTip(issue: WordTipIssue): boolean {
  return issue.type !== "grammar" && issue.type !== "style";
}

export function wordsFromSuggestion(text: string, lang: Lang): string[] {
  if (lang === "ja") {
    return localTokens(text)
      .filter((token) => token.kind === "word")
      .map((token) => token.text);
  }
  return frenchWords(text);
}

export async function glossSuggestion(
  text: string,
  lang: Lang
): Promise<LessonWord[]> {
  const words = wordsFromSuggestion(text, lang);
  if (!words.length) return [];
  if (lang === "ja") {
    return localTokens(text)
      .filter((token) => token.kind === "word")
      .map((token) => ({
        word: token.text,
        meaning: token.en || "",
        pronunciation: [token.kana && token.kana !== token.text ? token.kana : "", token.romaji]
          .filter(Boolean)
          .join(" · "),
      }));
  }
  try {
    const res = await fetch("/api/gloss", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ words: [...new Set(words)], context: text.slice(0, 400) }),
    });
    const data = res.ok ? await res.json() : {};
    const info = (data.info || {}) as Record<string, { en?: string; ipa?: string }>;
    const glosses = (data.glosses || {}) as Record<string, string>;
    const pronunciations = (data.pronunciations || {}) as Record<string, string>;
    return words.map((word) => {
      const hit = info[word] || info[word.toLowerCase()];
      return {
        word,
        meaning: String(hit?.en || glosses[word] || glosses[word.toLowerCase()] || "").trim(),
        pronunciation: String(
          hit?.ipa || pronunciations[word] || pronunciations[word.toLowerCase()] || ""
        ).trim(),
      };
    });
  } catch {
    return words.map((word) => ({ word, meaning: "", pronunciation: "" }));
  }
}

export async function lessonsFromIssues(
  issues: WordTipIssue[],
  lang: Lang,
  sourceKind: string,
  sourceId: string | null
) {
  const tips = issues.filter(isWordTip).slice(0, 12);
  const lessons = [];
  for (const issue of tips) {
    lessons.push({
      type: issue.type || "vocabulary",
      original: issue.original || "",
      suggestion: issue.suggestion || "",
      explanation: issue.explanation || "",
      words: await glossSuggestion(issue.suggestion || issue.original, lang),
      sourceKind,
      sourceId,
    });
  }
  return lessons;
}
