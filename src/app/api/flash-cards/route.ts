import { z } from "zod";
import { jsonWithOwner, storageOwner } from "@/lib/api-owner";
import {
  readJsonBodyCapped,
  requireConversationCaller,
  requireJsonContentType,
} from "@/lib/api-guard";
import { listFlashCards, upsertFlashCards } from "@/lib/flash-cards";

const cardSchema = z.object({
  front: z.string().min(1).max(400),
  meaning: z.string().min(1).max(800),
  pronunciation: z.string().max(64).optional().nullable(),
  source: z.string().max(32).optional().nullable(),
});

const bodySchema = z.object({
  cards: z.array(cardSchema).min(1).max(40),
});

export async function GET(request: Request) {
  const gate = await requireConversationCaller(request, { write: false });
  if (!gate.ok) return gate.response;
  const { owner, newRateCookie } = gate;

  try {
    const cards = await listFlashCards(storageOwner(owner, request));
    return jsonWithOwner(
      { cards, ownerLabel: owner.label },
      owner,
      { newRateCookie }
    );
  } catch (e) {
    return jsonWithOwner(
      {
        error: e instanceof Error ? e.message : "Failed to list flash cards",
        cards: [],
      },
      owner,
      { status: 500, newRateCookie }
    );
  }
}

export async function POST(request: Request) {
  const badType = requireJsonContentType(request);
  if (badType) return badType;

  const gate = await requireConversationCaller(request, { write: true });
  if (!gate.ok) return gate.response;
  const { owner, newRateCookie } = gate;

  try {
    const body = await readJsonBodyCapped(request, 32_768);
    if (!body.ok) return body.response;
    const parsed = bodySchema.safeParse(body.json);
    if (!parsed.success) {
      return jsonWithOwner({ error: "Invalid cards payload" }, owner, {
        status: 400,
        newRateCookie,
      });
    }
    const { cards, saved } = await upsertFlashCards(
      storageOwner(owner, request),
      parsed.data.cards
    );
    return jsonWithOwner(
      { cards, saved, ownerLabel: owner.label },
      owner,
      { newRateCookie }
    );
  } catch (e) {
    return jsonWithOwner(
      {
        error: e instanceof Error ? e.message : "Failed to save flash cards",
      },
      owner,
      { status: 500, newRateCookie }
    );
  }
}
