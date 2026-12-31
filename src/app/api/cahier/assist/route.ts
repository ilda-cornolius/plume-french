import { NextResponse } from "next/server";
import { z } from "zod";
import {
  attachRateCookie,
  consumePaidLlmQuota,
  resolvePracticeCaller,
} from "@/lib/api-guard";
import {
  deckTitleFromTurns,
  localCardsFromTurns,
  localSuggestions,
  type CahierTurn,
} from "@/lib/cahier-help";
import { infoManyLocal } from "@/lib/fr-gloss";
import { langFromRequest, langMeta } from "@/lib/language";
import { JA_NOTEBOOK_SYSTEM, localJaNotebook } from "@/lib/ja/ai";
import { hasJapanese } from "@/lib/ja/kana";
import { chatCompletion } from "@/lib/llm";

const turnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
  original: z.string().max(4000).optional(),
  intent: z.string().max(500).optional(),
});

const bodySchema = z.object({
  messages: z.array(turnSchema).min(1).max(40),
});

const SYSTEM = `You help a French learner continue a conversation and review useful language.
Return ONLY valid JSON:
{
  "suggestions": ["short French or mixed prompt", "..."],
  "cards": [{ "front": "French word or phrase", "back": "English meaning" }]
}
Suggestions: 3 or 4 short prompts the learner can tap next, based on this conversation.
Cards: useful words and phrases from the conversation, at most 16. Front is French. Back is a short English meaning.`;

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("Model did not return JSON");
  }
}

function localPayload(turns: CahierTurn[]) {
  const cards = localCardsFromTurns(turns);
  const words = cards.filter((c) => c.tags.includes("word")).map((c) => c.front);
  const info = infoManyLocal(words);
  return {
    suggestions: localSuggestions(turns),
    cards: cards.map((c) => {
      const hit = info[c.front] || info[c.front.toLowerCase()];
      if (!hit) return c;
      const back = [
        hit.en && hit.en !== "…" ? hit.en : c.back,
        hit.ipa ? `Pronunciation: ${hit.ipa}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      return { ...c, back };
    }),
    title: deckTitleFromTurns(turns),
    provider: "local" as const,
  };
}

export async function POST(req: Request) {
  try {
    const gate = await resolvePracticeCaller(req);
    if ("response" in gate) return gate.response;

    const json = await req.json();
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid conversation" }, { status: 400 });
    }

    const turns = parsed.data.messages as CahierTurn[];
    const lang = langFromRequest(req, json);
    const ja = lang === "ja";
    const fallback = ja ? localJaNotebook(turns) : localPayload(turns);

    if (gate.paid && consumePaidLlmQuota(gate.owner.ownerId)) {
      const llm = await chatCompletion(
        [
          { role: "system", content: ja ? JA_NOTEBOOK_SYSTEM : SYSTEM },
          {
            role: "user",
            content: turns
              .map((t) => `${t.role}: ${t.content}`)
              .join("\n")
              .slice(0, 6000),
          },
        ],
        { json: true, temperature: 0.4 }
      );
      if (llm?.content.trim()) {
        try {
          const raw = extractJson(llm.content) as {
            suggestions?: unknown;
            cards?: unknown;
          };
          const suggestions = Array.isArray(raw.suggestions)
            ? raw.suggestions
                .filter((s): s is string => typeof s === "string" && s.trim().length > 0 && (!ja || hasJapanese(s)))
                .map((s) => s.trim().slice(0, 140))
                .slice(0, 4)
            : [];
          const cards = Array.isArray(raw.cards)
            ? raw.cards
                .map((item) => {
                  if (!item || typeof item !== "object") return null;
                  const c = item as Record<string, unknown>;
                  const front = typeof c.front === "string" ? c.front.trim() : "";
                  const back = typeof c.back === "string" ? c.back.trim() : "";
                  if (!front || !back || (ja && !hasJapanese(front))) return null;
                  return {
                    front: front.slice(0, 500),
                    back: back.slice(0, 1000),
                    tags: [...langMeta(lang).ankiTags, ja ? "notebook" : "cahier"],
                  };
                })
                .filter((c): c is NonNullable<typeof c> => !!c)
                .slice(0, 24)
            : [];
          if (suggestions.length || cards.length) {
            const res = NextResponse.json({
              suggestions: suggestions.length ? suggestions : fallback.suggestions,
              cards: cards.length ? cards : fallback.cards,
              title: fallback.title,
              provider: llm.provider,
            });
            return attachRateCookie(res, gate.newRateCookie);
          }
        } catch {
          // local fallback
        }
      }
    }

    const res = NextResponse.json(fallback);
    return attachRateCookie(res, gate.newRateCookie);
  } catch {
    return NextResponse.json(
      { error: "Could not prepare suggestions just now." },
      { status: 500 }
    );
  }
}
