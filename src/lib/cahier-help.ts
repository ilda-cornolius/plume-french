import { localGloss, localIpa } from "@/lib/fr-gloss";

export type CahierTurn = {
  role: "user" | "assistant";
  content: string;
  original?: string;
  intent?: string;
};

export type CahierCardDraft = {
  front: string;
  back: string;
  tags: string[];
};

const STOPWORDS = new Set(
  `
  je j tu il elle on nous vous ils elles me te se le la les un une des du de d
  à au aux en y mon ma mes ton ta tes son sa ses notre nos votre vos leur leurs
  ce cet cette ces qui que quoi dont où ou et mais donc car parce si ne pas plus
  très bien mal peu ça ca c est suis es sommes êtes sont ai as a avons avez ont
  vais vas va allons allez vont veux veut peux peut dois doit
  the a an to of and or in on for with my your i you he she we they is am are
  was were be been have has had do does did this that it
  `.
    split(/\s+/)
    .filter(Boolean)
);

const TOKEN_RE = /[\p{L}\p{M}\p{N}'’-]+/gu;

function tokensOf(text: string): string[] {
  return text.match(TOKEN_RE) || [];
}

function cleanWord(word: string): string {
  return word.replace(/^['’-]+|['’-]+$/g, "").trim();
}

export function usefulWordsFromTurns(turns: CahierTurn[], limit = 16): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const turn of turns) {
    for (const raw of tokensOf(turn.content)) {
      const word = cleanWord(raw);
      const key = word.toLowerCase();
      if (word.length < 3) continue;
      if (STOPWORDS.has(key)) continue;
      if (/^\d+$/.test(key)) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(word);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export function usefulPhrasesFromTurns(
  turns: CahierTurn[],
  limit = 6
): { front: string; back: string }[] {
  const out: { front: string; back: string }[] = [];
  const seen = new Set<string>();
  for (const turn of turns) {
    if (turn.role !== "user") continue;
    const front = turn.content.trim();
    if (front.length < 8) continue;
    const key = front.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const back =
      turn.intent?.trim() ||
      (turn.original && turn.original.trim() !== front
        ? turn.original.trim()
        : "Phrase from this conversation");
    out.push({ front, back });
    if (out.length >= limit) break;
  }
  return out;
}

export function localCardsFromTurns(turns: CahierTurn[]): CahierCardDraft[] {
  const cards: CahierCardDraft[] = [];
  for (const phrase of usefulPhrasesFromTurns(turns)) {
    cards.push({
      front: phrase.front,
      back: phrase.back,
      tags: ["plume", "cahier", "phrase"],
    });
  }
  for (const word of usefulWordsFromTurns(turns)) {
    const en = localGloss(word);
    const ipa = localIpa(word);
    const back = [
      en || "Look up this word",
      ipa ? `Pronunciation: ${ipa}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    cards.push({
      front: word,
      back,
      tags: ["plume", "cahier", "word"],
    });
  }
  return cards.slice(0, 24);
}

function blobOf(turns: CahierTurn[]): string {
  return turns
    .map((t) => `${t.content} ${t.original || ""} ${t.intent || ""}`)
    .join(" \n ")
    .toLowerCase();
}

function has(blob: string, re: RegExp): boolean {
  return re.test(blob);
}

export function localSuggestions(turns: CahierTurn[]): string[] {
  const blob = blobOf(turns);
  const lastUser =
    [...turns].reverse().find((t) => t.role === "user")?.content || "";
  const prompts: string[] = [];

  if (!lastUser) {
    return [
      "Parle-moi de ta journée.",
      "I went to the store today",
      "Qu'est-ce que tu aimes manger ?",
      "Je want to practice French.",
    ];
  }

  if (has(blob, /magasin|store|shop|marché|market/)) {
    prompts.push("Qu'est-ce que tu as acheté ?");
    prompts.push("Tu y vas souvent ?");
  }
  if (has(blob, /mang|eat|pizza|café|cafe|faim|hungry|restaurant/)) {
    prompts.push("Tu cuisines souvent ?");
    prompts.push("Quel est ton plat préféré ?");
  }
  if (has(blob, /ami|amie|friend|famille|family/)) {
    prompts.push("Tu vois tes amis le week-end ?");
  }
  if (has(blob, /voyage|paris|train|travel|vacances/)) {
    prompts.push("Où veux-tu aller ensuite ?");
  }
  if (has(blob, /travail|work|école|school|étudier/)) {
    prompts.push("Ta journée a été longue ?");
  }
  if (has(blob, /week-end|weekend/)) {
    prompts.push("Tu as un plan pour dimanche ?");
  }

  prompts.push("Raconte-moi un peu plus.");
  prompts.push("Et demain, tu fais quoi ?");
  prompts.push("Pourquoi c'est important pour toi ?");

  const unique: string[] = [];
  for (const p of prompts) {
    if (!unique.includes(p)) unique.push(p);
    if (unique.length >= 4) break;
  }
  return unique;
}

export function deckTitleFromTurns(turns: CahierTurn[]): string {
  const firstUser = turns.find((t) => t.role === "user")?.content.trim();
  if (!firstUser) return "Cahier deck";
  const oneLine = firstUser.replace(/\s+/g, " ").slice(0, 42);
  return oneLine.length < firstUser.replace(/\s+/g, " ").length
    ? `Cahier · ${oneLine}…`
    : `Cahier · ${oneLine}`;
}
