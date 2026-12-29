/**
 * `fetch` bound to one learning language. Get it with `fetcherFor(lang)` so
 * requests made after the learner switches language stay in the original one.
 */
import { langKey, withLang, type Lang } from "./language";

/** Notified when this client writes to AnkiWeb. */
export const onAnkiWrite = { run: () => {} };

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const cache = new Map<string, Fetcher>();

function memo(key: string, make: () => Fetcher): Fetcher {
  let f = cache.get(key);
  if (!f) cache.set(key, (f = make()));
  return f;
}

export function fetcherFor(lang: Lang): Fetcher {
  return memo(lang, () => (url, init) => {
    if (/^\/api\/anki\/(add-notes|disconnect|connect)/.test(url)) onAnkiWrite.run();
    return window.fetch(withLang(url, lang), init);
  });
}

/* ---------- on-device conversation history ---------- */

type Message = { role: string; content: string; meta?: unknown };
type Stored = {
  id: string;
  kind: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  preview: string | null;
  messages: Message[];
};

const KEY = "lune_conversations_v1";
const LABEL = "this device";
const down = new Set<Lang>();

function read(lang: Lang): Stored[] {
  try {
    return JSON.parse(localStorage.getItem(langKey(KEY, lang)) || "[]") as Stored[];
  } catch {
    return [];
  }
}
function write(lang: Lang, list: Stored[]) {
  try {
    localStorage.setItem(langKey(KEY, lang), JSON.stringify(list.slice(0, 60)));
  } catch {
    // quota or private mode
  }
}
const reply = (body: object, status = 200) =>
  new Response(JSON.stringify({ ownerLabel: LABEL, ...body }), { status, headers: { "Content-Type": "application/json" } });

function onDevice(lang: Lang, url: string, init?: RequestInit): Response {
  const { pathname, searchParams } = new URL(url, "http://local");
  const id = pathname.split("/")[3];
  const method = init?.method || "GET";
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
  const list = read(lang);
  const now = new Date().toISOString();

  if (!id && method === "GET") {
    const kind = searchParams.get("kind");
    const conversations = list
      .filter((c) => !kind || c.kind === kind)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((c) => ({ ...c, messages: undefined }));
    return reply({ conversations });
  }
  if (!id) {
    const conversation: Stored = {
      id: `local-${crypto.randomUUID()}`,
      kind: body.kind,
      title: body.kind === "writing" ? "Writing practice" : "New chat",
      createdAt: now,
      updatedAt: now,
      preview: null,
      messages: [],
    };
    write(lang, [conversation, ...list]);
    return reply({ conversation });
  }
  const found = list.find((c) => c.id === id);
  if (!found) return reply({ error: "Not found" }, 404);
  const others = list.filter((c) => c.id !== id);
  if (method === "DELETE") {
    write(lang, others);
    return reply({ ok: true });
  }
  if (method === "PUT") {
    const messages = (body.messages as Message[]).slice(-80);
    const first = messages.find((m) => m.role === "user")?.content.replace(/\s+/g, " ").trim();
    const conversation = {
      ...found,
      messages,
      updatedAt: now,
      title: first ? (first.length > 48 ? `${first.slice(0, 48)}…` : first) : found.title,
      preview: messages[messages.length - 1]?.content.slice(0, 120) || null,
    };
    write(lang, [conversation, ...others]);
    return reply({ conversation });
  }
  return reply({ conversation: found });
}

/**
 * History fetcher for writing and chat. Japanese history moves to the device
 * when the server store is unavailable (for example without DATABASE_URL).
 */
export function historyFetcherFor(lang: Lang): Fetcher {
  const remote = fetcherFor(lang);
  if (lang === "fr") return remote;
  return memo(`history:${lang}`, () => async (url, init) => {
    if (!url.startsWith("/api/conversations")) return remote(url, init);
    if (down.has(lang) || url.startsWith("/api/conversations/local-")) return onDevice(lang, url, init);
    const listing = url.startsWith("/api/conversations?");
    try {
      const res = await remote(url, init);
      if (listing && (res.status >= 500 || res.status === 401 || res.status === 403)) {
        down.add(lang);
        return onDevice(lang, url, init);
      }
      return res;
    } catch (e) {
      if (!listing) throw e;
      down.add(lang);
      return onDevice(lang, url, init);
    }
  });
}
