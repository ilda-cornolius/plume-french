/** Browser-side Japanese tokens: instant local split, refined by the server in batches. */
import { withLang } from "@/lib/language";
import { needsFullDictionary, tokenizeJapanese, type JaToken } from "./tokenizer";

const cache = new Map<string, JaToken[]>();
const pending = new Map<string, Promise<JaToken[]>>();
let queue: { text: string; done: (t: JaToken[] | null) => void }[] = [];

export function localTokens(text: string): JaToken[] {
  let hit = cache.get(text);
  if (!hit) {
    if (cache.size > 800) cache.clear();
    hit = tokenizeJapanese(text);
    cache.set(text, hit);
  }
  return hit;
}

export const wantsRefinement = (text: string) =>
  text.length <= 2000 && needsFullDictionary(localTokens(text));

async function flush() {
  const batch = queue.slice(0, 40);
  queue = queue.slice(40);
  if (queue.length) setTimeout(flush, 30);
  let results: { tokens: JaToken[] }[] = [];
  try {
    const res = await fetch(withLang("/api/gloss", "ja"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texts: batch.map((b) => b.text) }),
    });
    if (res.ok) results = (await res.json()).results || [];
  } catch {
    // keep the local split
  }
  batch.forEach((b, i) => {
    const tokens = results[i]?.tokens;
    b.done(Array.isArray(tokens) && tokens.map((t) => t.text).join("") === b.text ? tokens : null);
  });
}

export function refinedTokens(text: string): Promise<JaToken[]> {
  if (!wantsRefinement(text)) return Promise.resolve(localTokens(text));
  let p = pending.get(text);
  if (!p) {
    p = new Promise<JaToken[]>((resolve) => {
      queue.push({
        text,
        done: (tokens) => {
          if (tokens) cache.set(text, tokens);
          else pending.delete(text);
          resolve(localTokens(text));
        },
      });
      if (queue.length === 1) setTimeout(flush, 30);
    });
    pending.set(text, p);
  }
  return p;
}
