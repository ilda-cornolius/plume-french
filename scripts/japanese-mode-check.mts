/**
 * Checks for Japanese mode and language separation.
 * Run: npx tsx scripts/japanese-mode-check.mts
 */
import assert from "node:assert/strict";
import { isImeComposing, langFromRequest, langKey, ownerForLang, withLang } from "../src/lib/language.ts";
import { furigana, hasJapanese, romajiToKana, toRomaji } from "../src/lib/ja/kana.ts";
import { needsFullDictionary, tokenizeJapanese } from "../src/lib/ja/tokenizer.ts";
import { extendedLexicon } from "../src/lib/ja/extended.ts";
import { localJaRewrite } from "../src/lib/ja/rewrite.ts";
import { localJaChatReply } from "../src/lib/ja/chat.ts";
import { localJaGrammarReply } from "../src/lib/ja/grammar.ts";
import { jaCardsFromTurns, jaSuggestions } from "../src/lib/ja/notebook.ts";
import * as content from "../src/lib/ja/content.ts";
import { JA_DEMO_COLLECTION } from "../src/lib/ja/demo-decks.ts";
import { readAnkiSaveDeck, writeAnkiSaveDeck, writeCachedAnkiDeckNames } from "../src/lib/anki-save-deck.ts";

// Language plumbing keeps French as the untouched default.
assert.equal(langKey("plume_progress_v1", "fr"), "plume_progress_v1");
assert.equal(langKey("plume_progress_v1", "ja"), "plume_progress_v1:ja");
assert.equal(ownerForLang("anon:1", "fr"), "anon:1");
assert.equal(withLang("/api/chat", "fr"), "/api/chat");
assert.equal(langFromRequest(new Request("http://x" + withLang("/api/c?kind=chat", "ja"))), "ja");
assert.equal(langFromRequest(new Request("http://x/api/c?lang=zz")), "fr");
assert.ok(isImeComposing({ nativeEvent: { isComposing: true } }));
assert.ok(isImeComposing({ keyCode: 229 }));
assert.ok(!isImeComposing({ keyCode: 13 }));

// Readings.
assert.equal(toRomaji("がっこう"), "gakkou");
assert.equal(romajiToKana("konnichiwa"), "こんにちわ");
assert.equal(romajiToKana("kak", { partial: true }), "かk");
assert.deepEqual(furigana("食べました", "たべました"), [{ base: "食", rt: "た" }, { base: "べました" }]);

// Segmentation.
const s = "私は日本語を勉強しています。";
const toks = tokenizeJapanese(s);
assert.equal(toks.map((t) => t.text).join(""), s);
assert.deepEqual(toks.map((t) => t.text), ["私", "は", "日本語", "を", "勉強しています", "。"]);
assert.equal(toks[1].romaji, "wa");
assert.equal(toks[2].kana, "にほんご");
for (const text of ["Hello 世界 3時に ok!", "ちょっと待って…", "ラーメン？"]) {
  assert.equal(tokenizeJapanese(text).map((t) => t.text).join(""), text);
}
assert.ok(tokenizeJapanese("経済について", extendedLexicon()).every((t) => t.en));

// Built-in content is fully covered by the browser lexicon.
for (const text of [
  content.JA_CHAT_GREETING, content.JA_NOTEBOOK_GREETING, ...content.JA_CHAT_STARTERS,
  ...Object.keys(content.JA_SUGGESTION_GLOSS), ...JA_DEMO_COLLECTION.notes.map((n) => n.fields[0]),
]) {
  assert.ok(!needsFullDictionary(tokenizeJapanese(text)), `uncovered: ${text}`);
}

// Rewrites and corrections.
const cases: [string, string][] = [
  ["I went to the store today", "今日は店に行きました。"],
  ["寿司を好きです", "寿司が好きです。"],
  ["昨日は楽しいでした", "昨日は楽しかったです。"],
  ["I want to eat with my 友達", "友達と食べたいです。"],
  ["watashi wa gakusei desu", "私は学生です。"],
  ["where is the bathroom", "トイレはどこですか。"],
];
for (const [input, out] of cases) {
  const r = localJaRewrite(input);
  assert.equal(r.corrected, out, input);
  assert.ok(r.issues.some((i) => i.type === "grammar"), `no grammar note: ${input}`);
}
for (const ex of content.JA_WRITING_EXAMPLES) assert.ok(localJaRewrite(ex).complete, ex);
assert.ok(!hasJapanese(localJaRewrite("I want to eat with my 友達").intent));
assert.ok(!localJaRewrite("一緒に行きましょう。").issues.some((i) => /destination/.test(i.explanation)));
assert.equal(localJaRewrite("quantum entanglement of bureaucracy").complete, false);

// Chat, grammar help and notebook.
const chat = localJaChatReply([{ role: "user", content: "I want to eat ramen" }]);
assert.ok(hasJapanese(chat.reply) && chat.correction);
const r = localJaRewrite("寿司を好きです");
const g = { notes: r.issues, original: r.original, corrected: r.corrected };
assert.match(localJaGrammarReply({ ...g, lastUser: "", followUp: false }), /Try this/);
assert.match(localJaGrammarReply({ ...g, lastUser: "ga", followUp: true }), /Looks right/);
const turns = [{ role: "user" as const, content: r.corrected, original: r.original, intent: "I like sushi" }];
assert.ok(jaSuggestions(turns).every(hasJapanese));
assert.ok(jaCardsFromTurns(turns).some((c) => c.front === "寿司" && /sushi/.test(c.back)));

// Separate Anki decks and the pre-rename deck.
const store = new Map<string, string>([["plume_anki_deck_names", JSON.stringify(["Plume · Appris", "X"])]]);
Object.assign(globalThis, {
  window: new EventTarget(),
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
});
assert.equal(readAnkiSaveDeck("fr"), "Lune · Appris");
assert.equal(readAnkiSaveDeck("ja"), "Lune · 日本語");
writeCachedAnkiDeckNames(["Plume · Appris"], "fr", false);
assert.equal(readAnkiSaveDeck("fr"), "Plume · Appris");
writeAnkiSaveDeck("JLPT", "ja");
assert.equal(readAnkiSaveDeck("ja"), "JLPT");
assert.equal(readAnkiSaveDeck("fr"), "Plume · Appris");
store.set("plume_anki_save_deck", "Plume · Appris");
writeCachedAnkiDeckNames([], "fr", true);
assert.equal(readAnkiSaveDeck("fr"), "Plume · Appris");

console.log("PASS japanese mode checks");
