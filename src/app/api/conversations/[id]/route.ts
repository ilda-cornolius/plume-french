import { z } from "zod";
import { jsonWithOwner, storageOwner } from "@/lib/api-owner";
import {
  readJsonBodyCapped,
  requireConversationCaller,
  requireJsonContentType,
} from "@/lib/api-guard";
import {
  deleteConversation,
  getConversation,
  replaceMessages,
} from "@/lib/conversations";

type Ctx = { params: Promise<{ id: string }> };

const META_MAX_JSON_CHARS = 2_048;

function cappedMeta(
  meta: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (meta == null) return null;
  try {
    const raw = JSON.stringify(meta);
    if (raw.length > META_MAX_JSON_CHARS) return null;
    return meta;
  } catch {
    return null;
  }
}

export async function GET(request: Request, ctx: Ctx) {
  const gate = await requireConversationCaller(request, { write: false });
  if (!gate.ok) return gate.response;
  const { owner, newRateCookie } = gate;
  const { id } = await ctx.params;
  try {
    const conversation = await getConversation(storageOwner(owner, request), id);
    if (!conversation) {
      return jsonWithOwner({ error: "Not found" }, owner, {
        status: 404,
        newRateCookie,
      });
    }
    return jsonWithOwner(
      { conversation, ownerLabel: owner.label },
      owner,
      { newRateCookie }
    );
  } catch (e) {
    return jsonWithOwner(
      { error: e instanceof Error ? e.message : "Failed to load" },
      owner,
      { status: 500, newRateCookie }
    );
  }
}

const putSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant", "system"]),
        content: z.string().min(0).max(8000),
        meta: z
          .record(z.string(), z.unknown())
          .nullable()
          .optional()
          .refine(
            (m) => {
              if (m == null) return true;
              try {
                return JSON.stringify(m).length <= META_MAX_JSON_CHARS;
              } catch {
                return false;
              }
            },
            { message: "meta too large" }
          ),
      })
    )
    .max(80),
});

export async function PUT(request: Request, ctx: Ctx) {
  const badType = requireJsonContentType(request);
  if (badType) return badType;

  const gate = await requireConversationCaller(request, { write: true });
  if (!gate.ok) return gate.response;
  const { owner, newRateCookie } = gate;
  const { id } = await ctx.params;
  try {
    // ~80 messages * 8k content ≈ 640k; hard-cap whole body at 256 KiB
    const body = await readJsonBodyCapped(request, 256 * 1024);
    if (!body.ok) return body.response;
    const parsed = putSchema.safeParse(body.json);
    if (!parsed.success) {
      return jsonWithOwner({ error: "Invalid messages" }, owner, {
        status: 400,
        newRateCookie,
      });
    }
    const conversation = await replaceMessages(
      storageOwner(owner, request),
      id,
      parsed.data.messages.map((m) => ({
        role: m.role,
        content: m.content,
        meta: cappedMeta(m.meta ?? null),
      }))
    );
    if (!conversation) {
      return jsonWithOwner({ error: "Not found" }, owner, {
        status: 404,
        newRateCookie,
      });
    }
    return jsonWithOwner({ conversation }, owner, { newRateCookie });
  } catch (e) {
    return jsonWithOwner(
      { error: e instanceof Error ? e.message : "Failed to save" },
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
    const ok = await deleteConversation(storageOwner(owner, request), id);
    if (!ok) {
      return jsonWithOwner({ error: "Not found" }, owner, {
        status: 404,
        newRateCookie,
      });
    }
    return jsonWithOwner({ ok: true }, owner, { newRateCookie });
  } catch (e) {
    return jsonWithOwner(
      { error: e instanceof Error ? e.message : "Failed to delete" },
      owner,
      { status: 500, newRateCookie }
    );
  }
}
