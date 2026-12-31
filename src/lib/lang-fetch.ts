/**
 * `fetch` bound to one learning language. Get it with `fetcherFor(lang)` so
 * requests made after the learner switches language stay in the original one.
 */
import {
  cacheServerConversation,
  createDeviceConversation,
  deleteDeviceConversation,
  DEVICE_HISTORY_NOTE,
  DEVICE_OWNER_LABEL,
  getDeviceConversation,
  listDeviceConversations,
  listDeviceLessons,
  mergeLessonLists,
  replaceDeviceLessons,
  replaceDeviceMessages,
  saveDeviceLessons,
  type DeviceConversation,
} from "./conversation-device";
import type { VocabularyLesson } from "./lessons";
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

const down = new Set<Lang>();

export function historyFellBackToDevice(lang: Lang): boolean {
  return down.has(lang);
}

const reply = (body: object, status = 200) =>
  new Response(JSON.stringify({ ownerLabel: DEVICE_OWNER_LABEL, store: "device", note: DEVICE_HISTORY_NOTE, ...body }), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function parseBody(init?: RequestInit): Record<string, unknown> {
  if (typeof init?.body !== "string" || !init.body) return {};
  try {
    return JSON.parse(init.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function onDeviceConversations(lang: Lang, url: string, init?: RequestInit): Response {
  const { pathname, searchParams } = new URL(url, "http://local");
  const id = pathname.split("/")[3];
  const method = (init?.method || "GET").toUpperCase();
  const body = parseBody(init);

  if (!id && method === "GET") {
    const kind = searchParams.get("kind");
    const conversations = listDeviceConversations(lang)
      .filter((c) => !kind || c.kind === kind)
      .map((c) => ({ ...c, messages: undefined }));
    return reply({ conversations });
  }
  if (!id && method === "POST") {
    const conversation = createDeviceConversation(
      lang,
      String(body.kind || "chat"),
      typeof body.title === "string" ? body.title : undefined
    );
    return reply({ conversation });
  }
  if (!id) return reply({ error: "Not found" }, 404);

  const found = getDeviceConversation(lang, id);
  if (!found && method !== "PUT") return reply({ error: "Not found" }, 404);
  if (method === "DELETE") {
    deleteDeviceConversation(lang, id);
    return reply({ ok: true });
  }
  if (method === "PUT") {
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const conversation = replaceDeviceMessages(
      lang,
      id,
      messages as DeviceConversation["messages"],
      found?.kind || "chat"
    );
    return reply({ conversation });
  }
  return reply({ conversation: found });
}

function onDeviceLessons(lang: Lang, init?: RequestInit): Response {
  const method = (init?.method || "GET").toUpperCase();
  if (method === "GET") {
    return reply({ lessons: listDeviceLessons(lang) });
  }
  if (method === "POST") {
    const body = parseBody(init);
    const incoming = Array.isArray(body.lessons) ? body.lessons : [];
    const lessons = saveDeviceLessons(
      lang,
      incoming as Parameters<typeof saveDeviceLessons>[1]
    );
    return reply({ lessons });
  }
  return reply({ error: "Method not allowed" }, 405);
}

function isConversationUrl(url: string): boolean {
  return url.startsWith("/api/conversations");
}

function isLessonUrl(url: string): boolean {
  return url.startsWith("/api/lessons");
}

async function cacheRemoteConversation(
  lang: Lang,
  url: string,
  init: RequestInit | undefined,
  res: Response
): Promise<void> {
  try {
    const data = await res.clone().json();
    if (data.conversation?.id) {
      cacheServerConversation(lang, {
        id: data.conversation.id,
        kind: data.conversation.kind,
        title: data.conversation.title,
        createdAt: data.conversation.createdAt,
        updatedAt: data.conversation.updatedAt,
        preview: data.conversation.preview ?? null,
        messages: data.conversation.messages || parseBody(init).messages || [],
      });
    }
    if (Array.isArray(data.conversations)) {
      for (const item of data.conversations as DeviceConversation[]) {
        const existing = getDeviceConversation(lang, item.id);
        cacheServerConversation(lang, {
          id: item.id,
          kind: item.kind,
          title: item.title,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          preview: item.preview ?? null,
          messages: existing?.messages || [],
        });
      }
    }
    const { pathname } = new URL(url, "http://local");
    const id = pathname.split("/")[3];
    if ((init?.method || "GET").toUpperCase() === "DELETE" && id) {
      deleteDeviceConversation(lang, id);
    }
  } catch {
    // keep the remote response even if the device copy fails
  }
}

async function cacheRemoteLessons(lang: Lang, res: Response): Promise<void> {
  try {
    const data = await res.clone().json();
    if (Array.isArray(data.lessons)) {
      replaceDeviceLessons(
        lang,
        mergeLessonLists(data.lessons as VocabularyLesson[], listDeviceLessons(lang))
      );
    }
  } catch {
    // ignore cache errors
  }
}

function mergeConversationListing(
  lang: Lang,
  remote: Response,
  url: string,
  data: {
    conversations?: Array<Record<string, unknown>>;
    ownerLabel?: string;
  }
): Response {
  const kind = new URL(url, "http://local").searchParams.get("kind");
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of data.conversations || []) {
    byId.set(String(item.id), item);
  }
  for (const local of listDeviceConversations(lang)) {
    if (kind && local.kind !== kind) continue;
    const current = byId.get(local.id);
    if (!current || local.updatedAt > String(current.updatedAt || "")) {
      byId.set(local.id, { ...local, messages: undefined });
    }
  }
  const conversations = [...byId.values()].sort((a, b) =>
    String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))
  );
  return new Response(
    JSON.stringify({
      ...data,
      conversations,
      store: "server",
    }),
    { status: remote.status, headers: { "Content-Type": "application/json" } }
  );
}

function shouldFallback(status: number): boolean {
  return status >= 500 || status === 401 || status === 403 || status === 404 || status === 429;
}

/**
 * History fetcher for writing, chat, notebook grammar help, and vocabulary
 * lessons. If the server store is unavailable, both languages keep working
 * from this device and the UI can show that clearly.
 */
export function historyFetcherFor(lang: Lang): Fetcher {
  const remote = fetcherFor(lang);
  return memo(`history:${lang}`, () => async (url, init) => {
    const historyUrl = isConversationUrl(url) || isLessonUrl(url);
    if (!historyUrl) return remote(url, init);

    // Imported conversations retain their original ID. A server 404
    // still falls through to the local store for unimported conversations.
    if (down.has(lang)) {
      return isLessonUrl(url)
        ? onDeviceLessons(lang, init)
        : onDeviceConversations(lang, url, init);
    }

    try {
      const res = await remote(url, init);
      if (shouldFallback(res.status)) {
        if (res.status >= 500 || res.status === 401 || res.status === 403) {
          down.add(lang);
        }
        return isLessonUrl(url)
          ? onDeviceLessons(lang, init)
          : onDeviceConversations(lang, url, init);
      }
      if (isLessonUrl(url) && res.ok) {
        await cacheRemoteLessons(lang, res);
        if ((init?.method || "GET").toUpperCase() === "GET") {
          const data = await res.clone().json();
          const lessons = mergeLessonLists(
            (data.lessons || []) as VocabularyLesson[],
            listDeviceLessons(lang)
          );
          return new Response(
            JSON.stringify({ ...data, lessons, store: data.store || "server" }),
            { status: res.status, headers: { "Content-Type": "application/json" } }
          );
        }
      }
      if (isConversationUrl(url) && res.ok) {
        await cacheRemoteConversation(lang, url, init, res);
        const listing = url.startsWith("/api/conversations?");
        if (listing) {
          const data = await res.clone().json();
          return mergeConversationListing(lang, res, url, data);
        }
        const detailId = new URL(url, "http://local").pathname.split("/")[3];
        if (detailId && (init?.method || "GET").toUpperCase() === "GET") {
          const data = await res.clone().json();
          const local = getDeviceConversation(lang, detailId);
          const remoteCount = Array.isArray(data.conversation?.messages)
            ? data.conversation.messages.length
            : 0;
          if (local && local.messages.length > remoteCount) {
            return new Response(
              JSON.stringify({
                conversation: local,
                ownerLabel: data.ownerLabel,
                store: "server",
              }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
        }
      }
      return res;
    } catch {
      down.add(lang);
      return isLessonUrl(url)
        ? onDeviceLessons(lang, init)
        : onDeviceConversations(lang, url, init);
    }
  });
}

/** Existing Japanese device key stays `lune_conversations_v1:ja`. French uses the unsuffixed key. */
export function conversationDeviceKey(lang: Lang): string {
  return langKey("lune_conversations_v1", lang);
}
