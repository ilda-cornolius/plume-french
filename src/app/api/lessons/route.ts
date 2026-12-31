import { z } from "zod";
import { jsonWithOwner, storageOwner } from "@/lib/api-owner";
import {
  readJsonBodyCapped,
  requireConversationCaller,
  requireJsonContentType,
} from "@/lib/api-guard";
import { listLessons, upsertLessons } from "@/lib/lessons";

export async function GET(request: Request) {
  const gate = await requireConversationCaller(request, { write: false });
  if (!gate.ok) return gate.response;
  const { owner, newRateCookie } = gate;
  try {
    const lessons = await listLessons(storageOwner(owner, request));
    return jsonWithOwner(
      { lessons, ownerLabel: owner.label, store: "server" },
      owner,
      { newRateCookie }
    );
  } catch (e) {
    return jsonWithOwner(
      {
        error: e instanceof Error ? e.message : "Failed to list lessons",
        lessons: [],
      },
      owner,
      { status: 500, newRateCookie }
    );
  }
}

const wordSchema = z.object({
  word: z.string().min(1).max(80),
  meaning: z.string().max(160).optional(),
  pronunciation: z.string().max(80).optional(),
});

const postSchema = z.object({
  lessons: z
    .array(
      z.object({
        type: z.string().min(1).max(40),
        original: z.string().max(240),
        suggestion: z.string().max(240),
        explanation: z.string().max(800).optional(),
        words: z.array(wordSchema).max(24).optional(),
        sourceKind: z.string().max(40).nullable().optional(),
        sourceId: z.string().max(80).nullable().optional(),
      })
    )
    .max(24),
});

export async function POST(request: Request) {
  const badType = requireJsonContentType(request);
  if (badType) return badType;

  const gate = await requireConversationCaller(request, { write: true });
  if (!gate.ok) return gate.response;
  const { owner, newRateCookie } = gate;

  try {
    const body = await readJsonBodyCapped(request, 64 * 1024);
    if (!body.ok) return body.response;
    const parsed = postSchema.safeParse(body.json);
    if (!parsed.success) {
      return jsonWithOwner({ error: "Invalid lessons" }, owner, {
        status: 400,
        newRateCookie,
      });
    }
    const lessons = await upsertLessons(
      storageOwner(owner, request),
      parsed.data.lessons.map((lesson) => ({
        type: lesson.type,
        original: lesson.original,
        suggestion: lesson.suggestion,
        explanation: lesson.explanation,
        words: (lesson.words || []).map((word) => ({
          word: word.word,
          meaning: word.meaning || "",
          pronunciation: word.pronunciation || "",
        })),
        sourceKind: lesson.sourceKind,
        sourceId: lesson.sourceId,
      }))
    );
    return jsonWithOwner(
      { lessons, ownerLabel: owner.label, store: "server" },
      owner,
      { newRateCookie }
    );
  } catch (e) {
    return jsonWithOwner(
      {
        error: e instanceof Error ? e.message : "Failed to save lessons",
      },
      owner,
      { status: 500, newRateCookie }
    );
  }
}
