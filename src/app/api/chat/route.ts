import { NextResponse } from "next/server";
import { z } from "zod";
import { attachRateCookie, resolvePracticeCaller } from "@/lib/api-guard";
import { LOCAL_CHAT_MODEL, localChatReply } from "@/lib/local-chat";
import { chatCompletion, getProviderStatus } from "@/lib/llm";

const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
});

const bodySchema = z.object({
  messages: z.array(messageSchema).min(1).max(40),
});

const SYSTEM = `You are Plume, a friendly French conversation partner for learners.
- Prefer French; keep replies short (1–3 sentences) at A2–B1 level unless the learner writes more advanced French.
- If they mix English, gently reply in correct French and include a brief English gloss in parentheses when helpful.
- Light corrections: if they make a clear mistake, show the fixed form once in italics-style quotes, then continue the chat.
- Stay warm and encouraging. Ask one follow-up question to keep the conversation going.
- Answer the learner's last message. Do not ignore what they just said.
- Topics: daily life, travel, food, hobbies, feelings — nothing medical/legal/dangerous.`;

export async function GET() {
  return NextResponse.json(getProviderStatus());
}

function localFallbackResponse(
  messages: { role: "user" | "assistant"; content: string }[],
  opts: {
    paid: boolean;
    configured: boolean;
    newRateCookie: string | null;
  }
) {
  const local = localChatReply(messages);
  const res = NextResponse.json({
    reply: local.reply,
    provider: "local",
    model: local.model || LOCAL_CHAT_MODEL,
    configured: opts.paid && opts.configured,
    message: opts.paid
      ? "No Gemini/Groq/OpenAI reply available — using local conversation that follows your last message."
      : "Using on-device conversation. Sign in for Gemini chat practice.",
  });
  return attachRateCookie(res, opts.newRateCookie);
}

export async function POST(req: Request) {
  try {
    const gate = await resolvePracticeCaller(req);
    if ("response" in gate) return gate.response;

    const json = await req.json();
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid messages" }, { status: 400 });
    }

    const status = getProviderStatus();
    if (gate.paid) {
      const llm = await chatCompletion(
        [
          { role: "system", content: SYSTEM },
          ...parsed.data.messages.map((m) => ({
            role: m.role as "user" | "assistant",
            content: m.content,
          })),
        ],
        { temperature: 0.7 }
      );

      if (llm?.content.trim()) {
        return NextResponse.json({
          reply: llm.content.trim(),
          provider: llm.provider,
          model: llm.model,
          configured: true,
        });
      }
    }

    return localFallbackResponse(parsed.data.messages, {
      paid: gate.paid,
      configured: status.configured,
      newRateCookie: gate.newRateCookie,
    });
  } catch {
    return NextResponse.json({ error: "Chat failed" }, { status: 500 });
  }
}
