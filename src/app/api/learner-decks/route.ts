import { z } from "zod";
import { jsonWithOwner, storageOwner } from "@/lib/api-owner";
import {
  readJsonBodyCapped,
  requireConversationCaller,
  requireJsonContentType,
} from "@/lib/api-guard";
import { createLearnerDeck, listLearnerDecks } from "@/lib/learner-decks";

export async function GET(request: Request) {
  const gate = await requireConversationCaller(request, { write: false });
  if (!gate.ok) return gate.response;
  const { owner, newRateCookie } = gate;
  try {
    const decks = await listLearnerDecks(storageOwner(owner, request));
    return jsonWithOwner(
      { decks, ownerLabel: owner.label },
      owner,
      { newRateCookie }
    );
  } catch (e) {
    return jsonWithOwner(
      {
        error: e instanceof Error ? e.message : "Failed to list decks",
        decks: [],
      },
      owner,
      { status: 500, newRateCookie }
    );
  }
}

const createSchema = z.object({
  title: z.string().min(1).max(120),
  sourceConversationId: z.string().max(80).nullable().optional(),
  cards: z
    .array(
      z.object({
        front: z.string().min(1).max(500),
        back: z.string().min(1).max(1000),
        tags: z.array(z.string().max(64)).max(12).optional(),
      })
    )
    .min(1)
    .max(40),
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
    const parsed = createSchema.safeParse(body.json);
    if (!parsed.success) {
      return jsonWithOwner({ error: "Invalid deck" }, owner, {
        status: 400,
        newRateCookie,
      });
    }
    const deck = await createLearnerDeck(storageOwner(owner, request), parsed.data);
    return jsonWithOwner({ deck, ownerLabel: owner.label }, owner, {
      newRateCookie,
    });
  } catch (e) {
    return jsonWithOwner(
      { error: e instanceof Error ? e.message : "Failed to save deck" },
      owner,
      { status: 500, newRateCookie }
    );
  }
}
