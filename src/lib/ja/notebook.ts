/** Suggestions and deck cards for the Japanese notebook. */
import type { CahierCardDraft, CahierTurn } from "@/lib/cahier-help";
import { contentReading, coreLexicon, romajiFor, tokenizeJapanese, type Lexicon } from "./tokenizer";

const SKIP = new Set("私 あなた ルネ これ それ あれ ここ そこ ある いる する なる くれる できる いい ない そう 言う 思う 今日 今 何か ください とても".split(" "));

export function cardBack(en: string, kana?: string, romaji?: string): string {
  const reading = [kana, romaji].filter(Boolean).join(" · ");
  return [en, reading].filter(Boolean).join("\n");
}

export function jaSuggestions(turns: CahierTurn[]): string[] {
  if (!turns.some((t) => t.role === "user")) {
    return ["今日はいい天気です。", "寿司が好きです。", "I went to the store today", "日本語を練習したいです。"];
  }
  const users = turns.filter((t) => t.role === "user");
  const t = users.map((u) => `${u.content} ${u.original || ""}`).join(" ").toLowerCase();
  const out: string[] = [];
  if (/店|買|スーパー|store|shop/.test(t)) out.push("本を買いました。", "よく買い物に行きます。");
  if (/食べ|飲|料理|寿司|ラーメン|ピザ|eat|food/.test(t)) out.push("よく料理します。", "ラーメンが大好きです。");
  if (/友達|家族|friend|family/.test(t)) out.push("週末に友達に会います。");
  if (/旅行|東京|日本に|電車|travel|trip/.test(t)) out.push("京都に行きたいです。", "一緒に行きましょう。");
  if (/仕事|学校|働|勉強|work|school|study/.test(t)) out.push("毎日忙しいです。");
  if (/週末|weekend/.test(t)) out.push("土曜日は休みです。");
  out.push("とても楽しかったです。", "明日は何をしますか。", "日本語を練習したいです。", "週末に友達に会います。");
  const used = new Set(users.map((u) => u.content.trim()));
  return [...new Set(out)].filter((s) => !used.has(s)).slice(0, 4);
}

export function jaCardsFromTurns(turns: CahierTurn[], lex: Lexicon = coreLexicon()): CahierCardDraft[] {
  const phrases: CahierCardDraft[] = [];
  const words: CahierCardDraft[] = [];
  const seen = new Set<string>();
  for (const turn of turns) {
    if (turn.role !== "user" || phrases.length >= 6) continue;
    const front = turn.content.trim();
    if (front.length < 3 || /[A-Za-z]{2,}/.test(front) || seen.has(front)) continue;
    const meaning = turn.intent?.trim() || (turn.original && turn.original.trim() !== front ? turn.original.trim() : "");
    if (!meaning) continue;
    seen.add(front);
    const r = contentReading(tokenizeJapanese(front, lex));
    phrases.push({ front: front.slice(0, 500), back: cardBack(meaning, r?.kana, r?.romaji).slice(0, 1000), tags: ["lune", "japanese", "notebook", "phrase"] });
  }
  // The learner's own words first, then words from the replies.
  const ordered = [...turns.filter((t) => t.role === "user"), ...turns.slice(1).filter((t) => t.role !== "user")];
  for (const turn of ordered) {
    for (const tok of tokenizeJapanese(turn.content, lex)) {
      if (words.length >= 16) break;
      if (tok.kind !== "word" || !tok.en || /^(f|c|num|unk)$/.test(tok.cls || "")) continue;
      const lemma = tok.lemma || tok.text;
      const suru = lemma.length > 2 && lemma.endsWith("する") && !lex.entries.has(lemma);
      const entry = lex.entries.get(suru ? lemma.slice(0, -2) : lemma);
      if (!entry || SKIP.has(entry.word) || seen.has(entry.word)) continue;
      if (entry.cls === "e" && /^(はい|いいえ)$/.test(entry.word)) continue;
      seen.add(entry.word);
      const romaji = romajiFor(entry.word, entry.reading);
      words.push({
        front: entry.word,
        back: cardBack(entry.en, entry.reading !== entry.word && /[一-龠]/.test(entry.word) ? entry.reading : "", romaji),
        tags: ["lune", "japanese", "notebook", "word"],
      });
    }
  }
  return [...phrases, ...words];
}

export function jaDeckTitle(turns: CahierTurn[]): string {
  const first = turns.find((t) => t.role === "user")?.content.replace(/\s+/g, " ").trim();
  if (!first) return "ノート deck";
  return `ノート · ${first.length > 24 ? `${first.slice(0, 24)}…` : first}`;
}
