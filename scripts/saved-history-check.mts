/**
 * Checks for saved word tips, language-separated history keys, and the
 * on-device fallback helpers.
 * Run: npx tsx scripts/saved-history-check.mts
 */
import assert from "node:assert/strict";
import { langKey } from "../src/lib/language.ts";
import {
  conversationDeviceKey,
} from "../src/lib/lang-fetch.ts";
import {
  DEVICE_HISTORY_NOTE,
  listDeviceConversations,
  listDeviceLessons,
  replaceDeviceMessages,
  saveDeviceLessons,
} from "../src/lib/conversation-device.ts";
import { wordsFromSuggestion } from "../src/lib/word-tips.ts";

assert.equal(langKey("lune_conversations_v1", "fr"), "lune_conversations_v1");
assert.equal(langKey("lune_conversations_v1", "ja"), "lune_conversations_v1:ja");
assert.equal(conversationDeviceKey("fr"), "lune_conversations_v1");
assert.equal(conversationDeviceKey("ja"), "lune_conversations_v1:ja");
assert.equal(langKey("plume_cahier_chats_v1", "fr"), "plume_cahier_chats_v1");
assert.equal(langKey("plume_progress_v1", "fr"), "plume_progress_v1");

const store = new Map<string, string>();
Object.assign(globalThis, {
  window: {},
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  },
});

replaceDeviceMessages("fr", "write-1", [
  { role: "user", content: "I am not mentally stable" },
  { role: "assistant", content: "Je ne suis pas très stable mentalement." },
], "writing");
replaceDeviceMessages("ja", "write-ja", [
  { role: "user", content: "I went to the store" },
  { role: "assistant", content: "店に行きました。" },
], "writing");

assert.equal(listDeviceConversations("fr").length, 1);
assert.equal(listDeviceConversations("ja").length, 1);
assert.equal(listDeviceConversations("fr")[0].messages[0].content, "I am not mentally stable");
assert.ok(store.has("lune_conversations_v1"));
assert.ok(store.has("lune_conversations_v1:ja"));
assert.equal(store.has("plume_cahier_chats_v1"), false);

saveDeviceLessons("fr", [
  {
    type: "vocabulary",
    original: "mentally stable",
    suggestion: "très stable mentalement",
    explanation: "Adding très sounds more natural.",
    words: [
      { word: "très", meaning: "very", pronunciation: "treh" },
      { word: "stable", meaning: "stable", pronunciation: "stah-BLUH" },
      { word: "mentalement", meaning: "mentally", pronunciation: "mahn-tal-MAHN" },
    ],
  },
]);
saveDeviceLessons("ja", [
  {
    type: "vocabulary",
    original: "went",
    suggestion: "行く",
    explanation: "行く means go.",
    words: [{ word: "行く", meaning: "go", pronunciation: "いく · iku" }],
  },
]);

assert.equal(listDeviceLessons("fr")[0].suggestion, "très stable mentalement");
assert.equal(listDeviceLessons("ja")[0].suggestion, "行く");
assert.equal(listDeviceLessons("fr")[0].words[0].meaning, "very");
assert.match(DEVICE_HISTORY_NOTE, /this device/);

assert.deepEqual(wordsFromSuggestion("très stable mentalement", "fr"), [
  "très",
  "stable",
  "mentalement",
]);

console.log("PASS saved history checks");
