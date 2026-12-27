/**
 * Daily grammar summary from saved chat text.
 * Gemini writes it when available; otherwise this on-device pass extracts
 * corrections, rules, and useful phrases.
 */

export type SummaryChatMessage = {
  role: "user" | "assistant";
  content: string;
  original?: string;
  correction?: {
    original: string;
    suggested: string;
    explanation: string;
  } | null;
};

export type SummaryChat = {
  source: string;
  title: string;
  messages: SummaryChatMessage[];
};

export const ON_DEVICE_SUMMARY_NOTICE =
  "Gemini is unavailable, so this summary was written on this device.";

export const GRAMMAR_DAY_SUMMARY_SYSTEM = `You write a short French-learning grammar summary from saved chats.
Use only the chat text you are given.
Cover:
- corrections (what the learner wrote and the better French)
- grammar rules that came up
- useful phrases worth remembering
Write in simple English, with French examples. Keep it to a few short bullets under those three headings. If a heading has nothing, say so in one line. Do not invent chats.`;

const RULE_HINT =
  /(être|etre|avoir|passé composé|passe compose|agreement|accord|gender|genre|article|subjunctive|subjonctif|imparfait|conditionnel|infinitive|preposition|préposition|partitive|negation|négation|tu\/vous|adjective|adjectif|aller|movement verb|verbe de mouvement)/i;

function clip(text: string, max = 140): string {
  const one = text.trim().replace(/\s+/g, " ");
  if (one.length <= max) return one;
  return `${one.slice(0, max - 1)}…`;
}

function uniquePush(list: string[], value: string, max: number): void {
  const item = clip(value);
  if (!item) return;
  const key = item.toLowerCase();
  if (list.some((x) => x.toLowerCase() === key)) return;
  if (list.length >= max) return;
  list.push(item);
}

function looksFrench(text: string): boolean {
  return /[àâäéèêëïîôùûüçœ]|(\b(je|tu|il|elle|nous|vous|ils|elles|le|la|les|un|une|des|est|suis|ai|pas)\b)/i.test(
    text
  );
}

function isPracticePrompt(text: string): boolean {
  return /^(please explain|peux-tu|can you|répète|repeat)\b/i.test(text.trim()) ||
    /\?\s*$/.test(text.trim());
}

function quotedPhrases(text: string): string[] {
  const found: string[] = [];
  const re = /«\s*([^»]{3,80})\s*»/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const phrase = match[1].trim();
    const before = text.slice(Math.max(0, match.index - 16), match.index);
    if (/\b(pas|not|never)\s*$/i.test(before)) continue;
    if (phrase.split(/\s+/).length < 2 && phrase.length < 14) continue;
    found.push(phrase);
  }
  return found;
}

function arrowCorrections(text: string): string[] {
  const found: string[] = [];
  for (const line of text.split(/\n+/)) {
    const hit = line.match(
      /(.{2,80}?)\s*(?:→|->)\s*(.{2,80}?)(?:\s+[—-]\s+(.{2,120}))?$/
    );
    if (!hit) continue;
    const original = hit[1].replace(/^\d+\.\s*/, "").trim();
    const suggestion = hit[2].trim();
    if (!original || !suggestion || original === suggestion) continue;
    found.push(
      hit[3]
        ? `${clip(original, 80)} → ${clip(suggestion, 80)} — ${clip(hit[3], 100)}`
        : `${clip(original, 80)} → ${clip(suggestion, 80)}`
    );
  }
  return found;
}

export function localGrammarDaySummary(chats: SummaryChat[]): string {
  const corrections: string[] = [];
  const rules: string[] = [];
  const phrases: string[] = [];

  for (const chat of chats) {
    for (const msg of chat.messages) {
      if (msg.correction?.suggested) {
        const from = msg.correction.original || msg.content;
        uniquePush(
          corrections,
          `${clip(from, 80)} → ${clip(msg.correction.suggested, 80)}${
            msg.correction.explanation
              ? ` — ${clip(msg.correction.explanation, 100)}`
              : ""
          }`,
          8
        );
      }
      if (
        msg.role === "user" &&
        msg.original &&
        msg.original.trim() &&
        msg.original.trim() !== msg.content.trim()
      ) {
        uniquePush(
          corrections,
          `${clip(msg.original, 80)} → ${clip(msg.content, 80)}`,
          8
        );
      }
      for (const arrow of arrowCorrections(msg.content)) {
        uniquePush(corrections, arrow, 8);
      }

      const blob = `${msg.content} ${msg.correction?.explanation || ""}`;
      if (RULE_HINT.test(blob) || /→/.test(msg.content)) {
        const sentences = msg.content
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter(
            (s) =>
              s.length > 20 &&
              !isPracticePrompt(s) &&
              (RULE_HINT.test(s) || /→/.test(s))
          );
        for (const sentence of sentences) uniquePush(rules, sentence, 6);
        if (msg.correction?.explanation) {
          uniquePush(rules, msg.correction.explanation, 6);
        }
      }

      if (
        looksFrench(msg.content) &&
        msg.content.trim().length <= 90 &&
        !isPracticePrompt(msg.content)
      ) {
        uniquePush(phrases, msg.content, 8);
      }
      if (msg.correction?.suggested) {
        uniquePush(phrases, msg.correction.suggested, 8);
      }
      for (const phrase of quotedPhrases(msg.content)) {
        uniquePush(phrases, phrase, 8);
      }
    }
  }

  const lines = [
    "Corrections",
    ...(corrections.length
      ? corrections.map((c) => `- ${c}`)
      : ["- No corrections stood out in these chats."]),
    "",
    "Rules",
    ...(rules.length
      ? rules.map((r) => `- ${r}`)
      : ["- No named grammar rule stood out. Review the phrases below."]),
    "",
    "Useful phrases",
    ...(phrases.length
      ? phrases.map((p) => `- ${p}`)
      : ["- Keep chatting, and useful French lines will collect here."]),
  ];
  return lines.join("\n");
}

export function formatChatsForSummary(chats: SummaryChat[]): string {
  return chats
    .map((chat, i) => {
      const turns = chat.messages
        .map((m) => {
          const bits = [`${m.role}: ${m.content}`];
          if (m.original && m.original !== m.content) {
            bits.push(`learner wrote: ${m.original}`);
          }
          if (m.correction?.suggested) {
            bits.push(
              `correction: ${m.correction.original} → ${m.correction.suggested} (${m.correction.explanation})`
            );
          }
          return bits.join(" | ");
        })
        .join("\n");
      return `Chat ${i + 1} (${chat.source}: ${chat.title})\n${turns}`;
    })
    .join("\n\n");
}
