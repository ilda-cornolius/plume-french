import { z } from "zod";
import { jsonWithOwner, storageOwner } from "@/lib/api-owner";
import {
  readJsonBodyCapped,
  requireConversationCaller,
  requireJsonContentType,
} from "@/lib/api-guard";
import {
  createConversation,
  listConversations,
  type ConversationKind,
} from "@/lib/conversations";

export async function GET(request: Request) {
  const gate = await requireConversationCaller(request, { write: false });
  if (!gate.ok) return gate.response;
  const { owner, newRateCookie } = gate;

  const url = new URL(request.url);
  const kindParam = url.searchParams.get("kind");
  const kind =
    kindParam === "chat" ||
    kindParam === "writing" ||
    kindParam === "cahier" ||
    kindParam === "grammar"
      ? (kindParam as ConversationKind)
      : undefined;

  try {
    const items = await listConversations(storageOwner(owner, request), kind);
    return jsonWithOwner(
      { conversations: items, ownerLabel: owner.label },
      owner,
      { newRateCookie }
    );
  } catch (e) {
    return jsonWithOwner(
      {
        error: e instanceof Error ? e.message : "Failed to list conversations",
        conversations: [],
      },
      owner,
      { status: 500, newRateCookie }
    );
  }
}

const createSchema = z.object({
  kind: z.enum(["chat", "writing", "cahier", "grammar"]),
  title: z.string().min(1).max(120).optional(),
});

export async function POST(request: Request) {
  const badType = requireJsonContentType(request);
  if (badType) return badType;

  const gate = await requireConversationCaller(request, { write: true });
  if (!gate.ok) return gate.response;
  const { owner, newRateCookie } = gate;

  try {
    const body = await readJsonBodyCapped(request, 8_192);
    if (!body.ok) return body.response;
    const parsed = createSchema.safeParse(body.json);
    if (!parsed.success) {
      return jsonWithOwner({ error: "Invalid body" }, owner, {
        status: 400,
        newRateCookie,
      });
    }
    const conversation = await createConversation(
      storageOwner(owner, request),
      parsed.data.kind,
      parsed.data.title
    );
    return jsonWithOwner(
      { conversation, ownerLabel: owner.label },
      owner,
      { newRateCookie }
    );
  } catch (e) {
    return jsonWithOwner(
      {
        error: e instanceof Error ? e.message : "Failed to create conversation",
      },
      owner,
      { status: 500, newRateCookie }
    );
  }
}
