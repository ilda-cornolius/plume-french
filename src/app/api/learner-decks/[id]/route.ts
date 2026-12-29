import { jsonWithOwner, storageOwner } from "@/lib/api-owner";
import { requireConversationCaller } from "@/lib/api-guard";
import { deleteLearnerDeck, getLearnerDeck } from "@/lib/learner-decks";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctx: Ctx) {
  const gate = await requireConversationCaller(request, { write: false });
  if (!gate.ok) return gate.response;
  const { owner, newRateCookie } = gate;
  const { id } = await ctx.params;
  try {
    const deck = await getLearnerDeck(storageOwner(owner, request), id);
    if (!deck) {
      return jsonWithOwner({ error: "Not found" }, owner, {
        status: 404,
        newRateCookie,
      });
    }
    return jsonWithOwner({ deck, ownerLabel: owner.label }, owner, {
      newRateCookie,
    });
  } catch (e) {
    return jsonWithOwner(
      { error: e instanceof Error ? e.message : "Failed to load deck" },
      owner,
      { status: 500, newRateCookie }
    );
  }
}

export async function DELETE(request: Request, ctx: Ctx) {
  const gate = await requireConversationCaller(request, { write: true });
  if (!gate.ok) return gate.response;
  const { owner, newRateCookie } = gate;
  const { id } = await ctx.params;
  try {
    const ok = await deleteLearnerDeck(storageOwner(owner, request), id);
    if (!ok) {
      return jsonWithOwner({ error: "Not found" }, owner, {
        status: 404,
        newRateCookie,
      });
    }
    return jsonWithOwner({ ok: true }, owner, { newRateCookie });
  } catch (e) {
    return jsonWithOwner(
      { error: e instanceof Error ? e.message : "Failed to delete deck" },
      owner,
      { status: 500, newRateCookie }
    );
  }
}
