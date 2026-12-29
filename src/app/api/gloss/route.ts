import { NextResponse } from "next/server";
import { langFromRequest } from "@/lib/language";
import { glossJapanese } from "@/lib/ja/ai";
import { z } from "zod";
import {
  attachRateCookie,
  consumePaidLlmQuota,
  resolvePracticeCaller,
} from "@/lib/api-guard";
import { chatCompletion, getProviderStatus } from "@/lib/llm";
import {
  infoManyLocal,
  localGloss,
  localIpa,
  normalizeSay,
  type WordInfo,
} from "@/lib/fr-gloss";

const bodySchema = z.object({
  words: z.array(z.string().min(1).max(64)).min(1).max(80),
  context: z.string().max(800).optional(),
});

/** Japanese arrives as whole texts because word boundaries need context. */
const jaSchema = z.object({
  texts: z.array(z.string().min(1).max(2000)).min(1).max(40),
});

export async function GET(req: Request) {
  if (langFromRequest(req) === "ja") {
    return NextResponse.json({
      ...getProviderStatus(),
      mode: "ja→en gloss + kana and romaji readings",
    });
  }
  return NextResponse.json({
    ...getProviderStatus(),
    mode: "fr→en gloss + English sound-alike",
  });
}

function pickField(
  map: Record<string, string> | undefined,
  word: string
): string | undefined {
  if (!map) return undefined;
  return (
    map[word] ||
    map[word.toLowerCase()] ||
    Object.entries(map).find(([k]) => k.toLowerCase() === word.toLowerCase())?.[1]
  );
}

export async function POST(req: Request) {
  try {
    const gate = await resolvePracticeCaller(req);
    if ("response" in gate) return gate.response;

    const json = await req.json();
    if (langFromRequest(req, json) === "ja") {
      const body = jaSchema.safeParse(json);
      if (!body.success) {
        return NextResponse.json({ error: "Invalid text" }, { status: 400 });
      }
      // At most one model call per batch.
      let calls = 0;
      const mayUseModel = () =>
        calls++ === 0 && gate.paid && consumePaidLlmQuota(gate.owner.ownerId);
      const results = [];
      for (const text of body.data.texts) {
        results.push(await glossJapanese(text, mayUseModel));
      }
      return attachRateCookie(
        NextResponse.json({ results }),
        gate.newRateCookie
      );
    }
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid words" }, { status: 400 });
    }

    const unique = [
      ...new Set(parsed.data.words.map((w) => w.trim()).filter(Boolean)),
    ];
    const info: Record<string, WordInfo> = infoManyLocal(unique);
    const glosses: Record<string, string> = {};
    const pronunciations: Record<string, string> = {};
    for (const [w, v] of Object.entries(info)) {
      glosses[w] = v.en;
      if (v.ipa) pronunciations[w] = v.ipa;
    }

    const missingEn = unique.filter((w) => !glosses[w]);
    const missingIpa = unique.filter((w) => !pronunciations[w]);
    const needLlm = [...new Set([...missingEn, ...missingIpa])];

    if (needLlm.length === 0) {
      return NextResponse.json({
        glosses,
        pronunciations,
        info,
        source: "local",
        configured: getProviderStatus().configured,
      });
    }

    const status = getProviderStatus();
    const paidLlmReady =
      gate.paid && status.configured && consumePaidLlmQuota(gate.owner.ownerId);
    if (!paidLlmReady) {
      for (const w of missingEn) glosses[w] = localGloss(w) || "…";
      for (const w of missingIpa) {
        pronunciations[w] = localIpa(w) || "";
      }
      const res = NextResponse.json({
        glosses,
        pronunciations,
        source: "local",
        configured: false,
        message: gate.paid
          ? status.configured
            ? "Using on-device glosses while the AI model is busy."
            : "Set GEMINI_API_KEY for fuller glosses & say-it spellings."
          : "Using on-device glosses. Sign in for Gemini glosses.",
      });
      return attachRateCookie(res, gate.newRateCookie);
    }

    const llm = await chatCompletion(
      [
        {
          role: "system",
          content: `You help English speakers learn French. For each French word return a short English gloss AND how to say it in English letters.
Return ONLY JSON:
{"items":{"frenchWord":{"en":"english gloss","say":"zhay-nee-AL"},...}}
Rules:
- en: 1–4 English words (base meaning in this sentence).
- False friends: magasin = shop/store (NOT magazine); librairie = bookstore (NOT library); pain = bread (NOT pain).
- say: English sound-alike ONLY — hyphenated syllables, CAPS on stress when helpful. Examples: bonjour→bohn-ZHOOR, magasin→mah-gah-ZAN, génial→zhay-nee-AL, je→zhuh, café→ka-FAY.
- NEVER use IPA or phonetic symbols (no /slashes/, no ə ɛ ɔ ʃ ʒ etc).
- Keep exact French keys as given.
- Function words stay short (je→zhuh, le→luh).`,
        },
        {
          role: "user",
          content: JSON.stringify({
            words: needLlm,
            context: parsed.data.context?.slice(0, 400) || null,
          }),
        },
      ],
      { json: true, temperature: 0.1 }
    );

    if (llm) {
      try {
        const raw = llm.content.trim();
        const start = raw.indexOf("{");
        const end = raw.lastIndexOf("}");
        const slice =
          start >= 0 && end > start ? raw.slice(start, end + 1) : raw;
        const obj = JSON.parse(slice) as {
          items?: Record<
            string,
            { en?: string; say?: string; ipa?: string }
          >;
          glosses?: Record<string, string>;
          pronunciations?: Record<string, string>;
        };

        for (const w of needLlm) {
          const item =
            obj.items?.[w] ||
            obj.items?.[w.toLowerCase()] ||
            Object.entries(obj.items || {}).find(
              ([k]) => k.toLowerCase() === w.toLowerCase()
            )?.[1];

          const hadLocalEn = Boolean(glosses[w] && glosses[w] !== "…");
          const llmEn =
            (item && typeof item.en === "string" && item.en.trim()) ||
            pickField(obj.glosses, w) ||
            "";
          // Never let the model overwrite a local dictionary gloss (e.g. magasin → magazine)
          const en = hadLocalEn
            ? glosses[w]
            : llmEn || glosses[w] || localGloss(w) || "…";

          const sayRaw =
            (item && typeof item.say === "string" && item.say.trim()) ||
            (item && typeof item.ipa === "string" && item.ipa.trim()) ||
            pickField(obj.pronunciations, w) ||
            pronunciations[w] ||
            "";
          const say =
            normalizeSay(sayRaw) ||
            pronunciations[w] ||
            localIpa(w) ||
            "";

          glosses[w] = String(en).slice(0, 48);
          if (say) pronunciations[w] = say;
          info[w] = { en: glosses[w], ipa: pronunciations[w] || "" };
        }

        return NextResponse.json({
          glosses,
          pronunciations,
          info,
          source: llm.provider,
          model: llm.model,
          configured: true,
        });
      } catch {
        // fall through
      }
    }

    for (const w of missingEn) glosses[w] = glosses[w] || "…";
    return NextResponse.json({
      glosses,
      pronunciations,
      source: "local",
      configured: status.configured,
    });
  } catch {
    return NextResponse.json({ error: "Gloss failed" }, { status: 500 });
  }
}
