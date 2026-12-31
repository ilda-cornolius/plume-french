import { NextResponse } from "next/server";
import { z } from "zod";
import {
  attachRateCookie,
  consumePaidLlmQuota,
  readJsonBodyCapped,
  requireJsonContentType,
  resolvePracticeCaller,
} from "@/lib/api-guard";
import {
  formatChatsForSummary,
  GRAMMAR_DAY_SUMMARY_SYSTEM,
  localGrammarDaySummary,
  ON_DEVICE_SUMMARY_NOTICE,
  type SummaryChat,
} from "@/lib/grammar-day-summary";
import { chatCompletion, getProviderStatus } from "@/lib/llm";

const correctionSchema = z.object({
  original: z.string().max(500),
  suggested: z.string().max(500),
  explanation: z.string().max(1000),
});

const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
  original: z.string().max(4000).optional(),
  correction: correctionSchema.nullable().optional(),
});

const chatSchema = z.object({
  source: z.string().max(40),
  title: z.string().max(120),
  messages: z.array(messageSchema).min(1).max(80),
});

const bodySchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  chats: z.array(chatSchema).min(1).max(16),
});

function localResponse(
  chats: SummaryChat[],
  opts: { configured: boolean; newRateCookie: string | null }
) {
  const res = NextResponse.json({
    summary: localGrammarDaySummary(chats),
    engine: "on-device",
    notice: ON_DEVICE_SUMMARY_NOTICE,
    configured: opts.configured,
  });
  return attachRateCookie(res, opts.newRateCookie);
}

export async function POST(req: Request) {
  try {
    const badType = requireJsonContentType(req);
    if (badType) return badType;

    const gate = await resolvePracticeCaller(req);
    if ("response" in gate) return gate.response;

    const body = await readJsonBodyCapped(req, 96_000);
    if (!body.ok) return body.response;
    const parsed = bodySchema.safeParse(body.json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "That day's chats could not be summarized." },
        { status: 400 }
      );
    }

    const chats: SummaryChat[] = parsed.data.chats;
    const status = getProviderStatus();

    if (
      gate.paid &&
      status.configured &&
      consumePaidLlmQuota(gate.owner.ownerId)
    ) {
      const llm = await chatCompletion(
        [
          { role: "system", content: GRAMMAR_DAY_SUMMARY_SYSTEM },
          {
            role: "user",
            content: `Day: ${parsed.data.day}\n\n${formatChatsForSummary(chats)}`,
          },
        ],
        { temperature: 0.2 }
      );
      if (llm?.content.trim()) {
        return NextResponse.json({
          summary: llm.content.trim(),
          engine: llm.provider,
          notice: null,
          configured: true,
        });
      }
    }

    return localResponse(chats, {
      configured: status.configured,
      newRateCookie: gate.newRateCookie,
    });
  } catch {
    return NextResponse.json(
      { error: "The grammar summary could not be written just now." },
      { status: 500 }
    );
  }
}
