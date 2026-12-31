import { NextResponse } from "next/server";
import { z } from "zod";
import { attachRateCookie, resolvePracticeCaller } from "@/lib/api-guard";
import {
  GRAMMAR_CHAT_SYSTEM,
  localGrammarReply,
} from "@/lib/grammar-chat";
import { langFromRequest } from "@/lib/language";
import { JA_GRAMMAR_SYSTEM, localJaGrammarReply } from "@/lib/ja/grammar";
import { chatCompletion, getProviderStatus } from "@/lib/llm";

const noteSchema = z.object({
  original: z.string().max(500),
  suggestion: z.string().max(500),
  explanation: z.string().max(1000),
});

const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
});

const bodySchema = z.object({
  notes: z.array(noteSchema).min(1).max(20),
  original: z.string().max(4000).optional(),
  corrected: z.string().max(4000).optional(),
  messages: z.array(messageSchema).min(1).max(40),
});

export async function POST(req: Request) {
  try {
    const gate = await resolvePracticeCaller(req);
    if ("response" in gate) return gate.response;

    const json = await req.json();
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid grammar chat payload" },
        { status: 400 }
      );
    }

    const ja = langFromRequest(req, json) === "ja";
    const { notes, messages } = parsed.data;
    const original = parsed.data.original || "";
    const corrected = parsed.data.corrected || "";
    const lastUser =
      [...messages].reverse().find((m) => m.role === "user")?.content || "";
    const followUp = messages.some((m) => m.role === "assistant");

    if (gate.paid) {
      const llm = await chatCompletion(
        [
          { role: "system", content: ja ? JA_GRAMMAR_SYSTEM : GRAMMAR_CHAT_SYSTEM },
          {
            role: "user",
            content: [
              "Grammar notes to explain:",
              ...notes.map(
                (n, i) =>
                  `${i + 1}. ${n.original} → ${n.suggestion} — ${n.explanation}`
              ),
              original ? `Learner wrote: ${original}` : "",
              corrected ? `Rewrite: ${corrected}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
          },
          ...messages.map((m) => ({
            role: m.role as "user" | "assistant",
            content: m.content,
          })),
        ],
        { temperature: 0.3 }
      );
      if (llm) {
        return NextResponse.json({
          reply: llm.content.trim(),
          provider: llm.provider,
          model: llm.model,
          configured: true,
        });
      }
    }

    const status = getProviderStatus();
    const res = NextResponse.json({
      reply: (ja ? localJaGrammarReply : localGrammarReply)({
        notes,
        original,
        corrected,
        lastUser,
        followUp,
      }),
      provider: "local",
      model: ja ? "lune-local-ja-grammar" : "plume-local-grammar",
      configured: gate.paid && status.configured,
    });
    return attachRateCookie(res, gate.newRateCookie);
  } catch {
    return NextResponse.json({ error: "Grammar chat failed" }, { status: 500 });
  }
}
