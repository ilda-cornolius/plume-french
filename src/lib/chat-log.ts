import { langKey, type Lang } from "@/lib/language";
/**
 * On-device log of learner chats: Parler, Cahier, and Ask Lune.
 * Always kept in this browser so Grammar notes can read them when the
 * live site has no database.
 */

import {
  cahierStore,
  type CahierChat,
} from "@/lib/cahier-store";

export type ChatLogSource = "parler" | "cahier" | "grammar";

export type ChatLogCorrection = {
  original: string;
  suggested: string;
  explanation: string;
};

export type ChatLogMessage = {
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  original?: string;
  intent?: string;
  correction?: ChatLogCorrection | null;
};

export type ChatLog = {
  id: string;
  source: ChatLogSource;
  title: string;
  createdAt: string;
  updatedAt: string;
  preview: string | null;
  messages: ChatLogMessage[];
};

export type DaySummaryCache = {
  day: string;
  hash: string;
  summary: string;
  engine: "gemini" | "groq" | "openai" | "on-device";
  notice: string | null;
};

const LOGS_KEY = "plume_chat_logs_v1";
const SUMMARIES_KEY = "plume_grammar_day_summaries_v1";
const MAX_LOGS = 80;
const MAX_MESSAGES = 200;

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

function titleFromMessages(messages: ChatLogMessage[], fallback: string): string {
  const firstUser = messages.find((m) => m.role === "user")?.content.trim();
  if (!firstUser) return fallback;
  const oneLine = firstUser.replace(/\s+/g, " ").slice(0, 48);
  return oneLine.length < firstUser.replace(/\s+/g, " ").length
    ? `${oneLine}…`
    : oneLine;
}

function previewOf(messages: ChatLogMessage[]): string | null {
  const last = messages[messages.length - 1]?.content?.trim();
  return last ? last.slice(0, 120) : null;
}

function defaultTitle(source: ChatLogSource): string {
  if (source === "cahier") return "Cahier chat";
  if (source === "grammar") return "Ask Lune";
  return "Parler chat";
}

export function hasLearnerTurn(messages: { role: string }[]): boolean {
  return messages.some((m) => m.role === "user");
}

export function listChatLogs(lang: Lang = "fr"): ChatLog[] {
  return readJson<ChatLog[]>(langKey(LOGS_KEY, lang), []).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
}

export function getChatLog(id: string, lang: Lang): ChatLog | null {
  return listChatLogs(lang).find((c) => c.id === id) || null;
}

export function listChatLogsBySource(source: ChatLogSource, lang: Lang): ChatLog[] {
  return listChatLogs(lang).filter((c) => c.source === source);
}

function stampMessages(
  incoming: Omit<ChatLogMessage, "createdAt">[] | ChatLogMessage[],
  previous: ChatLogMessage[] | undefined,
  now: string
): ChatLogMessage[] {
  return incoming.slice(-MAX_MESSAGES).map((m, i) => {
    const prior = previous?.[i];
    const incomingAt =
      "createdAt" in m && typeof m.createdAt === "string" ? m.createdAt : "";
    const createdAt =
      incomingAt ||
      (prior && prior.role === m.role && prior.content === m.content
        ? prior.createdAt
        : now);
    return {
      role: m.role,
      content: m.content,
      createdAt,
      original: m.original,
      intent: m.intent,
      correction: m.correction ?? null,
    };
  });
}

export function upsertChatLog(input: {
  id: string;
  source: ChatLogSource;
  title?: string;
  createdAt?: string;
  updatedAt?: string;
  messages: Array<
    Omit<ChatLogMessage, "createdAt"> & { createdAt?: string }
  >;
}, lang: Lang): ChatLog {
  const now = new Date().toISOString();
  const existing = listChatLogs(lang);
  const found = existing.find((c) => c.id === input.id);
  const messages = stampMessages(input.messages, found?.messages, now);
  const chat: ChatLog = {
    id: input.id,
    source: input.source,
    title:
      input.title?.trim() ||
      titleFromMessages(messages, found?.title || defaultTitle(input.source)),
    createdAt: found?.createdAt || input.createdAt || now,
    updatedAt: input.updatedAt || now,
    preview: previewOf(messages),
    messages,
  };
  const next = [chat, ...existing.filter((c) => c.id !== chat.id)].slice(
    0,
    MAX_LOGS
  );
  writeJson(langKey(LOGS_KEY, lang), next);
  return chat;
}

export function deleteChatLog(id: string, lang: Lang): void {
  writeJson(
    langKey(LOGS_KEY, lang),
    listChatLogs(lang).filter((c) => c.id !== id)
  );
}

function fromCahier(chat: CahierChat): ChatLog {
  return {
    id: chat.id,
    source: "cahier",
    title: chat.title,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
    preview: chat.preview,
    messages: chat.messages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({
        role: m.role,
        content: m.content,
        createdAt: chat.updatedAt || chat.createdAt,
        original: m.original,
        intent: m.intent,
      })),
  };
}

function richer(a: ChatLog, b: ChatLog): ChatLog {
  if (a.messages.length !== b.messages.length) {
    return a.messages.length > b.messages.length ? a : b;
  }
  return a.updatedAt >= b.updatedAt ? a : b;
}

/** Merge device logs, Cahier chats already stored in this browser, and any extra chats. */
export function collectSavedChats(extra: ChatLog[] = []): ChatLog[] {
  const byId = new Map<string, ChatLog>();
  const add = (chat: ChatLog) => {
    if (!chat.id || !hasLearnerTurn(chat.messages)) return;
    const prev = byId.get(chat.id);
    byId.set(chat.id, prev ? richer(prev, chat) : chat);
  };
  for (const chat of listChatLogs()) add(chat);
  for (const chat of cahierStore("fr").listLocalCahierChats()) add(fromCahier(chat));
  // Ask Lune can keep a separate log ID for the same server transcript.
  const transcript = (chat: ChatLog) => JSON.stringify(chat.messages.map(m => [m.role,m.content]));
  const localGrammar = new Set([...byId.values()].filter(c => c.source === "grammar").map(transcript));
  for (const chat of extra) {
    if (chat.source === "grammar" && !byId.has(chat.id) && localGrammar.has(transcript(chat))) continue;
    add(chat);
  }
  return [...byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function dayKeyFromIso(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDayHeading(day: string): string {
  const date = new Date(`${day}T12:00:00`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export type DayChatSlice = ChatLog & { day: string };

export type DayGroup = {
  day: string;
  heading: string;
  chats: DayChatSlice[];
};

function chatDays(chat: ChatLog): string[] {
  const days = new Set<string>();
  for (const m of chat.messages) {
    const key = dayKeyFromIso(m.createdAt);
    if (key) days.add(key);
  }
  if (!days.size) {
    const key = dayKeyFromIso(chat.updatedAt || chat.createdAt);
    if (key) days.add(key);
  }
  return [...days];
}

export function groupChatsByDay(chats: ChatLog[]): DayGroup[] {
  const groups = new Map<string, DayChatSlice[]>();
  for (const chat of chats) {
    for (const day of chatDays(chat)) {
      const messages = chat.messages.filter(
        (m) => dayKeyFromIso(m.createdAt) === day
      );
      const slice: DayChatSlice = {
        ...chat,
        day,
        messages: messages.length ? messages : chat.messages,
      };
      const list = groups.get(day) || [];
      list.push(slice);
      groups.set(day, list);
    }
  }
  return [...groups.keys()]
    .sort((a, b) => b.localeCompare(a))
    .map((day) => ({
      day,
      heading: formatDayHeading(day),
      chats: (groups.get(day) || []).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt)
      ),
    }));
}

const SUMMARY_VERSION = "v2";

export function dayContentHash(chats: DayChatSlice[]): string {
  const blob = chats
    .map((c) =>
      [
        c.id,
        c.source,
        ...c.messages.map(
          (m) =>
            `${m.role}:${m.content}:${m.original || ""}:${m.correction?.suggested || ""}`
        ),
      ].join("|")
    )
    .join("\n");
  let h = 2166136261;
  for (let i = 0; i < blob.length; i++) {
    h ^= blob.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${SUMMARY_VERSION}:${(h >>> 0).toString(16)}`;
}

export function readDaySummary(day: string, hash: string): DaySummaryCache | null {
  const all = readJson<Record<string, DaySummaryCache>>(SUMMARIES_KEY, {});
  const found = all[day];
  if (!found || found.hash !== hash) return null;
  return found;
}

export function writeDaySummary(entry: DaySummaryCache): void {
  const all = readJson<Record<string, DaySummaryCache>>(SUMMARIES_KEY, {});
  all[entry.day] = entry;
  writeJson(SUMMARIES_KEY, all);
}

export function sourceLabel(source: ChatLogSource): string {
  if (source === "cahier") return "Cahier";
  if (source === "grammar") return "Ask Lune";
  return "Parler";
}
