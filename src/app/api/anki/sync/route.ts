import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { attachRateCookie, guardAnkiHeavy } from "@/lib/api-guard";
import { ankiDownloadCollection } from "@/lib/ankiweb";
import { parseAnkiCollection } from "@/lib/anki-parse";
import { JA_DEMO_COLLECTION } from "@/lib/ja/demo-decks";
import { langFromRequest } from "@/lib/language";
import { DEMO_COLLECTION as FR_DEMO_COLLECTION } from "@/lib/demo-decks";
import {
  COOKIE_NAME,
  decryptSession,
  encryptSession,
  sessionCookieOptions,
  type StoredAnkiSession,
} from "@/lib/session";

async function syncCollection(req: Request) {
  const DEMO_COLLECTION = langFromRequest(req) === "ja" ? JA_DEMO_COLLECTION : FR_DEMO_COLLECTION;
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  const session = token
    ? decryptSession<StoredAnkiSession>(token)
    : null;

  if (!session?.hkey) {
    const rate = await guardAnkiHeavy("sync", null);
    if (!rate.ok) return rate.response;
    return attachRateCookie(
      NextResponse.json({
        connected: false,
        demo: true,
        username: null,
        collection: DEMO_COLLECTION,
        message:
          "Not connected to AnkiWeb — showing labeled demo decks. Connect to sync your collection.",
      }),
      rate.newRateCookie
    );
  }

  const rate = await guardAnkiHeavy("sync", session.hkey);
  if (!rate.ok) return rate.response;

  try {
    const { bytes, endpoint } = await ankiDownloadCollection({
      hkey: session.hkey,
      endpoint: session.endpoint,
    });
    const collection = await parseAnkiCollection(bytes);

    const res = NextResponse.json({
      connected: true,
      demo: false,
      username: session.username,
      connectedAt: session.connectedAt,
      collection,
      message: "Synced from AnkiWeb.",
      endpoint,
    });

    if (endpoint && endpoint !== session.endpoint) {
      const updated: StoredAnkiSession = { ...session, endpoint };
      res.cookies.set(
        COOKIE_NAME,
        encryptSession(updated),
        sessionCookieOptions()
      );
    }
    return attachRateCookie(res, rate.newRateCookie);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "AnkiWeb sync failed";
    const safe = message.replace(/password|passwd|hkey/gi, "[redacted]");
    return attachRateCookie(
      NextResponse.json({
        connected: true,
        demo: true,
        username: session.username,
        connectedAt: session.connectedAt,
        collection: DEMO_COLLECTION,
        message: `Live sync failed (${safe}). Showing labeled demo data.`,
        error: safe,
      }),
      rate.newRateCookie
    );
  }
}

export async function GET(req: Request) {
  return syncCollection(req);
}

export async function POST(req: Request) {
  return syncCollection(req);
}
