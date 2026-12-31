/** On-device copies of conversations and vocabulary lessons. */

import { langKey, type Lang } from "./language";
import type { LessonWord, VocabularyLesson } from "./lessons";

export type DeviceMessage = {
  role: string;
  content: string;
  meta?: unknown;
};

export type DeviceConversation = {
  id: string;
  kind: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  preview: string | null;
  messages: DeviceMessage[];
};

const CONV_KEY = "lune_conversations_v1";
const LESSON_KEY = "lune_vocabulary_lessons_v1";
export const DEVICE_OWNER_LABEL = "this device";
export const DEVICE_HISTORY_NOTE =
  "Tips and past chats stay on this device. Server history needs a database on the live site.";

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // quota or private mode
  }
}

function convKey(lang: Lang): string {
  return langKey(CONV_KEY, lang);
}

function lessonKey(lang: Lang): string {
  return langKey(LESSON_KEY, lang);
}

export function listDeviceConversations(lang: Lang): DeviceConversation[] {
  return readJson<DeviceConversation[]>(convKey(lang), []).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
}

export function getDeviceConversation(
  lang: Lang,
  id: string
): DeviceConversation | null {
  return listDeviceConversations(lang).find((c) => c.id === id) || null;
}

export function saveDeviceConversation(
  lang: Lang,
  conversation: DeviceConversation
): DeviceConversation {
  const others = listDeviceConversations(lang).filter((c) => c.id !== conversation.id);
  writeJson(convKey(lang), [conversation, ...others].slice(0, 60));
  return conversation;
}

export function deleteDeviceConversation(lang: Lang, id: string): void {
  writeJson(
    convKey(lang),
    listDeviceConversations(lang).filter((c) => c.id !== id)
  );
}

export function createDeviceConversation(
  lang: Lang,
  kind: string,
  title?: string
): DeviceConversation {
  const now = new Date().toISOString();
  const conversation: DeviceConversation = {
    id: `local-${crypto.randomUUID()}`,
    kind,
    title:
      title ||
      (kind === "writing"
        ? "Writing practice"
        : kind === "cahier"
          ? lang === "ja"
            ? "New notebook chat"
            : "New cahier chat"
          : kind === "grammar"
            ? "Ask Lune"
            : "New chat"),
    createdAt: now,
    updatedAt: now,
    preview: null,
    messages: [],
  };
  return saveDeviceConversation(lang, conversation);
}

export function replaceDeviceMessages(
  lang: Lang,
  id: string,
  messages: DeviceMessage[],
  kind = "chat"
): DeviceConversation | null {
  const found =
    getDeviceConversation(lang, id) ||
    saveDeviceConversation(lang, {
      id,
      kind,
      title:
        kind === "writing"
          ? "Writing practice"
          : kind === "grammar"
            ? "Ask Lune"
            : "New chat",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      preview: null,
      messages: [],
    });
  const capped = messages.slice(-80);
  const first = capped
    .find((m) => m.role === "user")
    ?.content.replace(/\s+/g, " ")
    .trim();
  const conversation: DeviceConversation = {
    ...found,
    messages: capped,
    updatedAt: new Date().toISOString(),
    title: first ? (first.length > 48 ? `${first.slice(0, 48)}…` : first) : found.title,
    preview: capped[capped.length - 1]?.content.slice(0, 120) || null,
  };
  return saveDeviceConversation(lang, conversation);
}

export function cacheServerConversation(
  lang: Lang,
  conversation: DeviceConversation
): void {
  saveDeviceConversation(lang, {
    ...conversation,
    messages: conversation.messages || [],
  });
}

export function listDeviceLessons(lang: Lang): VocabularyLesson[] {
  return readJson<VocabularyLesson[]>(lessonKey(lang), []).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
}

export function saveDeviceLessons(
  lang: Lang,
  incoming: {
    type: string;
    original: string;
    suggestion: string;
    explanation?: string;
    words?: LessonWord[];
    sourceKind?: string | null;
    sourceId?: string | null;
  }[]
): VocabularyLesson[] {
  const now = new Date().toISOString();
  const existing = listDeviceLessons(lang);
  for (const lesson of incoming) {
    const type = lesson.type.trim() || "vocabulary";
    const original = lesson.original.trim();
    const suggestion = lesson.suggestion.trim();
    if (!original && !suggestion) continue;
    const found = existing.find(
      (item) =>
        item.type === type &&
        item.original === original &&
        item.suggestion === suggestion
    );
    const next: VocabularyLesson = {
      id: found?.id || `local-${crypto.randomUUID()}`,
      type,
      original,
      suggestion,
      explanation: lesson.explanation || "",
      words: lesson.words || [],
      sourceKind: lesson.sourceKind || null,
      sourceId: lesson.sourceId || null,
      createdAt: found?.createdAt || now,
      updatedAt: now,
    };
    const idx = existing.findIndex((item) => item.id === next.id);
    if (idx >= 0) existing.splice(idx, 1);
    existing.unshift(next);
  }
  writeJson(lessonKey(lang), existing.slice(0, 80));
  return listDeviceLessons(lang);
}

export function replaceDeviceLessons(
  lang: Lang,
  lessons: VocabularyLesson[]
): void {
  writeJson(lessonKey(lang), lessons.slice(0, 80));
}

export function mergeLessonLists(
  primary: VocabularyLesson[],
  secondary: VocabularyLesson[]
): VocabularyLesson[] {
  const seen = new Set<string>();
  const out: VocabularyLesson[] = [];
  for (const lesson of [...primary, ...secondary]) {
    const key = `${lesson.type}\n${lesson.original.trim().toLowerCase()}\n${lesson.suggestion.trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(lesson);
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 80);
}
