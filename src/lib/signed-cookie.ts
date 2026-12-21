import { createHmac, timingSafeEqual } from "crypto";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cookieSecret(): string | null {
  const raw =
    process.env.PLUME_SESSION_SECRET?.trim() ||
    process.env.AUTH_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.CURSOR_APP_ID?.trim() ||
    "";
  return raw || null;
}

function mac(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

/** Sign a UUID so clients cannot forge owner or rate-limit cookies. */
export function signUuidCookie(id: string): string | null {
  const secret = cookieSecret();
  if (!secret || !UUID_RE.test(id)) return null;
  return `${id}.${mac(secret, id)}`;
}

/** Return the UUID only when the cookie is a valid server signature. */
export function readSignedUuidCookie(value: string | undefined): string | null {
  if (!value) return null;
  const secret = cookieSecret();
  if (!secret) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const id = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  if (!UUID_RE.test(id) || !sig) return null;
  const expected = mac(secret, id);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  if (!timingSafeEqual(a, b)) return null;
  return id;
}

export function canSignCookies(): boolean {
  return Boolean(cookieSecret());
}
