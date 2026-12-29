import { NextResponse } from "next/server";
import { z } from "zod";
import {
  aiConfigured,
  localAiRewrite,
  rewriteToFrench,
} from "@/lib/ai-rewrite";
import {
  attachRateCookie,
  consumePaidLlmQuota,
  resolvePracticeCaller,
} from "@/lib/api-guard";
import { langFromRequest } from "@/lib/language";
import { localJaResult, rewriteToJapanese } from "@/lib/ja/ai";
import { getProviderStatus } from "@/lib/llm";

const bodySchema = z.object({
  text: z.string().max(4000),
});

export async function POST(req: Request) {
  try {
    const gate = await resolvePracticeCaller(req);
    if ("response" in gate) return gate.response;

    const json = await req.json();
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const canUsePaidModel =
      gate.paid &&
      aiConfigured() &&
      consumePaidLlmQuota(gate.owner.ownerId);
    if (gate.paid && aiConfigured() && !canUsePaidModel) {
      return NextResponse.json(
        { error: "Too many requests — try again shortly." },
        { status: 429 }
      );
    }
    const text = parsed.data.text;
    const result = langFromRequest(req, json) === "ja"
      ? canUsePaidModel
        ? await rewriteToJapanese(text)
        : localJaResult(text)
      : canUsePaidModel
        ? await rewriteToFrench(text)
        : localAiRewrite(text.trim() || text);
    const status = getProviderStatus();
    const res = NextResponse.json({
      ...result,
      aiConfigured: gate.paid && aiConfigured(),
      providerStatus: gate.paid
        ? status
        : { configured: false, providers: status.providers, active: "local" },
    });
    return attachRateCookie(res, gate.newRateCookie);
  } catch {
    return NextResponse.json({ error: "Rewrite failed" }, { status: 500 });
  }
}

export async function GET() {
  const status = getProviderStatus();
  return NextResponse.json({
    aiConfigured: status.configured,
    ...status,
    hint: "Set GEMINI_API_KEY from Google AI Studio for full AI rewrites and chat.",
  });
}
