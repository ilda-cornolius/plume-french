/** Server-side Japanese prompts and model-backed helpers with local fallbacks. */
import type { RewriteIssue, RewriteResult } from "@/lib/ai-rewrite";
import type { CahierTurn } from "@/lib/cahier-help";
import { chatCompletion, getProviderStatus } from "@/lib/llm";
import { extendedLexicon } from "./extended";
import { hasJapanese, isKana, toHiragana } from "./kana";
import { jaCardsFromTurns, jaDeckTitle, jaSuggestions } from "./notebook";
import { localJaRewrite } from "./rewrite";
import { romajiFor, tokenizeJapanese, type JaToken } from "./tokenizer";

const REWRITE_SYSTEM = `You are Lune, a Japanese writing coach for English-speaking learners.
The learner may write English, Japanese, romaji, or a mix, often with mistakes.
1) Work out what they meant.
2) Write ONE natural, correct Japanese version (a short paragraph if they wrote more), in polite です／ます style unless they clearly wrote casual Japanese on purpose.
3) Explain the most useful changes or patterns.

Respond with ONLY valid JSON (no markdown):
{
  "intent": "short English translation of the corrected text",
  "corrected": "Japanese text",
  "issues": [
    { "type": "grammar|spelling|vocabulary|style|other", "original": "snippet from the input", "suggestion": "Japanese fix", "explanation": "one short English sentence" }
  ]
}
Rules:
- "corrected" and every "suggestion" use natural Japanese script only: no romaji, no spaces between words, no furigana in brackets.
- "explanation" is in English. Put romaji in parentheses after Japanese you quote there.
- Give 2–5 issues and always include at least one "grammar" issue naming the pattern (particle, verb form, politeness, word order). Use "vocabulary" for English words you translated.
- If referring to yourself, write your name as ルネ (Lune).`;

export const JA_CHAT_SYSTEM = `You are Lune (ルネ), a friendly Japanese conversation partner for English-speaking beginners.
Keep the chat going like a real conversation. Reply in Japanese only, 1–3 short sentences, around JLPT N5–N4 with polite です／ます forms unless the learner writes more advanced Japanese.
Answer the learner's last message. Ask one natural follow-up question.
If they write English, romaji or a mix, still reply in Japanese.
Do not lecture. Optional corrections belong only in the correction field.

Respond with ONLY valid JSON (no markdown):
{
  "reply": "your conversational Japanese reply, without romaji or translation",
  "correction": null or {
    "original": "the learner's last message",
    "suggested": "a natural Japanese version",
    "explanation": "one short English sentence"
  }
}

Set correction to null when the last message is already clear Japanese.
Topics: daily life, travel, food, hobbies, feelings — nothing medical/legal/dangerous.`;

export const JA_NOTEBOOK_SYSTEM = `You help an English-speaking Japanese learner continue a conversation and review useful language.
Return ONLY valid JSON:
{
  "suggestions": ["short, simple Japanese sentence the learner could say next", "..."],
  "cards": [{ "front": "Japanese word or phrase", "back": "English meaning\\nkana reading · romaji" }]
}
Suggestions: 3 or 4 short beginner sentences based on this conversation, in Japanese script only.
Cards: at most 16 useful words (dictionary form) and phrases from the conversation. Front is Japanese script only. Back is a short English meaning, then a newline, then the kana reading and Hepburn romaji.`;

const GLOSS_SYSTEM = `You help English speakers learn Japanese. For each Japanese word return its meaning in context and its reading.
Return ONLY JSON: {"items":{"word":{"en":"english gloss","kana":"ひらがな","lemma":"dictionary form"}}}
- Keep the keys exactly as given.
- en: 1–4 English words.
- kana: the full reading of the given word in hiragana. Use katakana only for katakana words.`;

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const t = text.trim();
    const v = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}
const str = (v: unknown, max = 4000) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const TYPES: RewriteIssue["type"][] = ["intent", "grammar", "spelling", "vocabulary", "style", "other"];

export function localJaResult(text: string): RewriteResult {
  const { original, corrected, intent, issues, source, model } = localJaRewrite(text);
  return { original, corrected, intent, issues, source, model };
}

export async function rewriteToJapanese(text: string): Promise<RewriteResult> {
  const original = text.trim();
  if (!original) return localJaResult(original);
  const llm = await chatCompletion(
    [
      { role: "system", content: REWRITE_SYSTEM },
      { role: "user", content: `Rewrite into natural Japanese and explain:\n\n${original}` },
    ],
    { json: true, temperature: 0.3 }
  );
  const obj = llm && parseJson(llm.content);
  const corrected = str(obj?.corrected);
  if (!llm || !obj || !hasJapanese(corrected)) return localJaResult(original);
  const issues = (Array.isArray(obj.issues) ? obj.issues : []).slice(0, 10).flatMap((raw): RewriteIssue[] => {
    const i = (raw || {}) as Record<string, unknown>;
    const type = TYPES.includes(i.type as RewriteIssue["type"]) ? (i.type as RewriteIssue["type"]) : "other";
    const issue = { type, original: str(i.original, 400), suggestion: str(i.suggestion, 400), explanation: str(i.explanation, 900) };
    return issue.suggestion || issue.explanation ? [issue] : [];
  });
  return { original, corrected, intent: str(obj.intent, 480), issues, source: llm.provider, model: llm.model };
}

export function localJaNotebook(turns: CahierTurn[]) {
  return {
    suggestions: jaSuggestions(turns),
    cards: jaCardsFromTurns(turns, extendedLexicon()),
    title: jaDeckTitle(turns),
    provider: "local" as const,
  };
}

/** Tokenize with the extended lexicon, asking the model only for words still unknown. */
export async function glossJapanese(text: string, mayUseModel: () => boolean) {
  const tokens: JaToken[] = tokenizeJapanese(text, extendedLexicon());
  const missing = [...new Set(tokens.filter((t) => t.kind === "word" && !t.en).map((t) => t.text))].slice(0, 60);
  let source = "local";
  if (missing.length && getProviderStatus().configured && mayUseModel()) {
    const llm = await chatCompletion(
      [
        { role: "system", content: GLOSS_SYSTEM },
        { role: "user", content: JSON.stringify({ words: missing, context: text.slice(0, 400) }) },
      ],
      { json: true, temperature: 0.1 }
    );
    const items = (llm && parseJson(llm.content)?.items) as Record<string, Record<string, unknown>> | undefined;
    if (llm && items && typeof items === "object") {
      source = llm.provider;
      for (const t of tokens) {
        const hit = items[t.text];
        if (t.kind !== "word" || t.en || !hit) continue;
        t.en = str(hit.en, 60);
        const kana = str(hit.kana, 80);
        if (!t.kana && isKana(kana)) {
          t.kana = toHiragana(kana);
          t.romaji = romajiFor(t.text, t.kana);
        }
        t.lemma = str(hit.lemma, 40) || t.lemma;
      }
    }
  }
  return { tokens, source };
}
