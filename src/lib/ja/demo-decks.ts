import type { AnkiCollectionData } from "@/lib/ankiweb";

const cards: [string, string, string, string[]][] = [
  ["日本語 · Essentials", "こんにちは", "hello / good afternoon\nkonnichiwa", ["greeting"]],
  ["日本語 · Essentials", "お願いします", "please\nおねがいします · onegai shimasu", ["politeness"]],
  ["日本語 · Essentials", "ありがとうございます", "thank you very much\narigatou gozaimasu", ["politeness"]],
  ["日本語 · Essentials", "お元気ですか。", "How are you?\nおげんきですか · ogenki desu ka", ["greeting"]],
  ["日本語 · Verbs", "食べます", "I eat / will eat\nたべます · tabemasu", ["食べる", "polite"]],
  ["日本語 · Verbs", "行きました", "went\nいきました · ikimashita", ["行く", "past"]],
  ["日本語 · Verbs", "飲みません", "don't drink / won't drink\nのみません · nomimasen", ["飲む", "negative"]],
  ["日本語 · Particles", "本を読みます。", "I read a book. を marks the object.\nほんをよみます · hon o yomimasu", ["particle"]],
  ["日本語 · Particles", "駅に行きます。", "I go to the station. に marks the destination.\nえきにいきます · eki ni ikimasu", ["particle"]],
  ["日本語 · Particles", "家で勉強します。", "I study at home. で marks where an action happens.\nいえでべんきょうします · ie de benkyou shimasu", ["particle"]],
];

/** Sample Japanese decks shown only when live AnkiWeb data is unavailable. */
export const JA_DEMO_COLLECTION: AnkiCollectionData = {
  syncedAt: new Date().toISOString(),
  decks: [...new Set(cards.map((c) => c[0]))].map((name, i) => ({
    id: `demo-ja-${i + 1}`,
    name,
    cardCount: cards.filter((c) => c[0] === name).length,
  })),
  notes: cards.map(([deckName, front, back, tags], i) => ({ id: i + 1, deckName, fields: [front, back], tags })),
};
