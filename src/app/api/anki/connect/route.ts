import { NextResponse } from "next/server";
import { z } from "zod";
import {
  attachRateCookie,
  guardAnkiConnect,
  noteAnkiConnectFailure,
  noteAnkiConnectSuccess,
  readJsonBodyCapped,
  requireJsonContentType,
} from "@/lib/api-guard";
import { ankiLogin, ankiMeta } from "@/lib/ankiweb";
import {
  COOKIE_NAME,
  encryptSession,
  sessionCookieOptions,
  type StoredAnkiSession,
} from "@/lib/session";

const bodySchema = z.object({
  username: z.string().min(1).max(200),
  password: z.string().min(1).max(500),
});

export async function POST(req: Request) {
  try {
    const badType = requireJsonContentType(req);
    if (badType) return badType;

    const gate = await guardAnkiConnect(req);
    if (!gate.ok) return gate.response;

    const body = await readJsonBodyCapped(req, 4_096);
    if (!body.ok) return attachRateCookie(body.response, gate.newRateCookie);
    const parsed = bodySchema.safeParse(body.json);
    if (!parsed.success) {
      return attachRateCookie(
        NextResponse.json(
          { error: "Username and password required" },
          { status: 400 }
        ),
        gate.newRateCookie
      );
    }

    const { username, password } = parsed.data;
    // Intentionally never log username/password or auth payloads
    let auth;
    try {
      auth = await ankiLogin(username, password);
    } catch (err) {
      const locked = noteAnkiConnectFailure(gate.key);
      if (locked) return attachRateCookie(locked, gate.newRateCookie);
      const message =
        err instanceof Error ? err.message : "Could not connect to AnkiWeb";
      const safe = message.replace(/password|passwd|hkey/gi, "[redacted]");
      return attachRateCookie(
        NextResponse.json({ error: safe }, { status: 401 }),
        gate.newRateCookie
      );
    }

    try {
      const { endpoint } = await ankiMeta(auth);
      auth = { ...auth, endpoint };
    } catch {
      // meta can fail on empty collections; hostKey success is enough to connect
    }

    noteAnkiConnectSuccess(gate.key);

    const session: StoredAnkiSession = {
      ...auth,
      username,
      connectedAt: new Date().toISOString(),
    };

    const token = encryptSession(session);
    const res = NextResponse.json({
      ok: true,
      username,
      connectedAt: session.connectedAt,
      endpoint: session.endpoint,
    });
    res.cookies.set(COOKIE_NAME, token, sessionCookieOptions());
    return attachRateCookie(res, gate.newRateCookie);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not connect to AnkiWeb";
    const safe = message.replace(/password|passwd|hkey/gi, "[redacted]");
    return NextResponse.json({ error: safe }, { status: 401 });
  }
}
