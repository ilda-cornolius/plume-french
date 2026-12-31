import { NextResponse } from "next/server";
import { z } from "zod";
import {
  attachRateCookie,
  consumePaidLlmQuota,
  consumePaidLocalQuota,
  resolvePracticeCaller,
} from "@/lib/api-guard";
import {
  LOCAL_CHAT_MODEL,
  localChatReply,
  type ChatCorrection,
} from "@/lib/local-chat";
import { langFromRequest } from "@/lib/language";
import { JA_CHAT_SYSTEM } from "@/lib/ja/ai";
import { localJaChatReply } from "@/lib/ja/chat";
import { hasJapanese } from "@/lib/ja/kana";
import { chatCompletion, getProviderStatus } from "@/lib/llm";

const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
});

const bodySchema = z.object({
  messages: z.array(messageSchema).min(1).max(40),
});

const SYSTEM = `You are Lune, a friendly French conversation partner for learners.
Keep the chat going like a real conversation. Reply in French, 1–3 short sentences, A2–B1 unless the learner writes more advanced French.
Answer the learner's last message. Ask one natural follow-up question.
If they mix English, still reply in French.
Do not lecture. Optional corrections belong only in the correction field, never as the main reply.

Respond with ONLY valid JSON (no markdown):
{
  "reply": "your conversational French reply",
  "correction": null or {
    "original": "the learner's last message",
    "suggested": "a clearer French version",
    "explanation": "one short English or French sentence"
  }
}

Set correction to null when the last message is already clear enough.
Topics: daily life, travel, food, hobbies, feelings — nothing medical/legal/dangerous.`;

export async function GET() {
  return NextResponse.json(getProviderStatus());
}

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

function normalizeCorrection(raw: unknown, ja = false): ChatCorrection | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const suggested =
    typeof obj.suggested === "string" ? obj.suggested.trim() : "";
  const original = typeof obj.original === "string" ? obj.original.trim() : "";
  const explanation =
    typeof obj.explanation === "string" ? obj.explanation.trim() : "";
  if (!suggested) return null;
  return {
    original: original || suggested,
    suggested,
    explanation: explanation ||
      `A clearer ${ja ? "Japanese" : "French"} version of your last message.`,
  };
}

function parseModelChat(content: string, ja = false): {
  reply: string;
  correction: ChatCorrection | null;
} {
  try {
    const raw = extractJson(content);
    const obj = (raw && typeof raw === "object" ? raw : {}) as Record<
      string,
      unknown
    >;
    const reply = typeof obj.reply === "string" ? obj.reply.trim() : "";
    if (reply) {
      return { reply, correction: normalizeCorrection(obj.correction, ja) };
    }
  } catch {
    // fall through to plain text
  }
  return { reply: content.trim(), correction: null };
}

function localFallbackResponse(
  messages: { role: "user" | "assistant"; content: string }[],
  opts: {
    paid: boolean;
    configured: boolean;
    newRateCookie: string | null;
    ja: boolean;
  }
) {
  const local = (opts.ja ? localJaChatReply : localChatReply)(messages);
  const res = NextResponse.json({
    reply: local.reply,
    correction: local.correction,
    provider: "local",
    model: local.model || LOCAL_CHAT_MODEL,
    configured: opts.paid && opts.configured,
    engine: "on-device",
    message: opts.paid
      ? "Gemini did not reply, so Lune used on-device conversation."
      : "On-device replies. Sign in to use Gemini for freer conversation.",
  });
  return attachRateCookie(res, opts.newRateCookie);
}

export async function POST(req: Request) {
  try {
    const gate = await resolvePracticeCaller(req);
    if ("response" in gate) {
      return gate.response;
    }

    const json = await req.json();
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "That message could not be sent. Try a shorter sentence." },
        { status: 400 }
      );
    }

    const ja = langFromRequest(req, json) === "ja";
    const status = getProviderStatus();
    if (gate.paid && status.configured && consumePaidLlmQuota(gate.owner.ownerId)) {
      const llm = await chatCompletion(
        [
          { role: "system", content: ja ? JA_CHAT_SYSTEM : SYSTEM },
          ...parsed.data.messages.map((m) => ({
            role: m.role as "user" | "assistant",
            content: m.content,
          })),
        ],
        { json: true, temperature: 0.7 }
      );

      if (llm?.content.trim()) {
        const parsedChat = parseModelChat(llm.content, ja);
        if (parsedChat.reply && (!ja || hasJapanese(parsedChat.reply))) {
          return NextResponse.json({
            reply: parsedChat.reply,
            correction: parsedChat.correction,
            provider: llm.provider,
            model: llm.model,
            configured: true,
            engine: llm.provider,
          });
        }
      }
    }

    if (gate.paid && !consumePaidLocalQuota(gate.owner.ownerId)) {
      return NextResponse.json(
        {
          error:
            "Too many messages just now. Wait a bit, then try again.",
        },
        { status: 429 }
      );
    }

    return localFallbackResponse(parsed.data.messages, {
      paid: gate.paid,
      configured: status.configured,
      newRateCookie: gate.newRateCookie,
      ja,
    });
  } catch {
    return NextResponse.json(
      { error: "Lune could not reply just now. Please try again." },
      { status: 500 }
    );
  }
}
