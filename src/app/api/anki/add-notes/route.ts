import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import {
  attachRateCookie,
  guardAnkiHeavy,
  readJsonBodyCapped,
  requireJsonContentType,
} from "@/lib/api-guard";
import { ankiDownloadCollection, ankiUploadCollection } from "@/lib/ankiweb";
import { langFromRequest, langMeta, quoteIn } from "@/lib/language";
import { addCardsToCollection, type LearnableCard } from "@/lib/anki-mutate";
import {
  COOKIE_NAME,
  decryptSession,
  encryptSession,
  sessionCookieOptions,
  type StoredAnkiSession,
} from "@/lib/session";

const cardSchema = z.object({
  front: z.string().min(1).max(2000),
  back: z.string().min(1).max(4000),
  tags: z.array(z.string().max(64)).max(20).optional(),
});

const bodySchema = z.object({
  cards: z.array(cardSchema).min(1).max(40),
  deckName: z.string().min(1).max(120).optional(),
});

export async function POST(req: Request) {
  const badType = requireJsonContentType(req);
  if (badType) return badType;

  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  const session = token
    ? decryptSession<StoredAnkiSession>(token)
    : null;

  if (!session?.hkey) {
    return NextResponse.json(
      {
        error: "Connect AnkiWeb first to upload cards.",
        needsConnect: true,
      },
      { status: 401 }
    );
  }

  const rate = await guardAnkiHeavy("add", session.hkey);
  if (!rate.ok) return rate.response;

  try {
    const body = await readJsonBodyCapped(req, 256 * 1024);
    if (!body.ok) return attachRateCookie(body.response, rate.newRateCookie);
    const parsed = bodySchema.safeParse(body.json);
    if (!parsed.success) {
      return attachRateCookie(
        NextResponse.json({ error: "Invalid cards payload" }, { status: 400 }),
        rate.newRateCookie
      );
    }

    const lang = langFromRequest(req, body.json);
    let auth = { hkey: session.hkey, endpoint: session.endpoint };
    const { bytes: downloaded, endpoint } = await ankiDownloadCollection(auth);
    auth = { ...auth, endpoint };

    const { bytes, added, deckName, deckId } = await addCardsToCollection(
      downloaded,
      parsed.data.cards as LearnableCard[],
      parsed.data.deckName || langMeta(lang).defaultAnkiDeck,
      lang === "ja" ? langMeta(lang).ankiTags : undefined
    );

    if (added === 0) {
      return attachRateCookie(
        NextResponse.json({
          ok: true,
          added: 0,
          message: "No new cards to add.",
        }),
        rate.newRateCookie
      );
    }

    const uploadedEndpoint = await ankiUploadCollection(auth, bytes);

    const res = NextResponse.json({
      ok: true,
      added,
      deckName,
      deckId,
      message: `Uploaded ${added} card(s) to ${quoteIn(deckName, lang)} on AnkiWeb.`,
    });

    if (uploadedEndpoint !== session.endpoint) {
      const updated: StoredAnkiSession = {
        ...session,
        endpoint: uploadedEndpoint,
      };
      res.cookies.set(
        COOKIE_NAME,
        encryptSession(updated),
        sessionCookieOptions()
      );
    }
    return attachRateCookie(res, rate.newRateCookie);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "AnkiWeb upload failed";
    const safe = message.replace(/password|passwd|hkey|key=/gi, "[redacted]");
    return attachRateCookie(
      NextResponse.json({ error: safe }, { status: 502 }),
      rate.newRateCookie
    );
  }
}
