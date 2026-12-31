import { langKey, type Lang } from "./language";

export const deviceKeys = {
  conversations: "lune_conversations_v1",
  logs: "plume_chat_logs_v1",
  notebooks: "plume_cahier_chats_v1",
  decks: "plume_learner_decks_v1",
  lessons: "lune_vocabulary_lessons_v1",
  cards: "plume_flash_cards_v1",
  summaries: "plume_grammar_day_summaries_v1",
  progress: "plume_progress_v1",
} as const;

export function readTransfer(lang: Lang) {
  return Object.fromEntries(Object.entries(deviceKeys).map(([name, key]) => {
    const raw = localStorage.getItem(langKey(key, lang));
    const value = raw === null ? null : JSON.parse(raw);
    if (raw !== null && (!value || typeof value !== "object" ||
        Array.isArray(value) !== !["summaries", "progress"].includes(name))) {
      throw new Error("Unexpected local data");
    }
    return [name, value];
  }));
}
