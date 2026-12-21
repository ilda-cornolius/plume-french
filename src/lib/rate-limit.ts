import { cookies } from "next/headers";
import {
  canSignCookies,
  readSignedUuidCookie,
  signUuidCookie,
} from "@/lib/signed-cookie";

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

type Lockout = { fails: number; lockedUntil: number };
const lockouts = new Map<string, Lockout>();

/** Opaque browser bucket cookie — server-minted and HMAC-signed. */
export const RATE_COOKIE = "plume_rl";

export function rateLimitOk(
  key: string,
  max: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const cur = buckets.get(key);
  if (!cur || now >= cur.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (cur.count >= max) return false;
  cur.count += 1;
  return true;
}

export function isLockedOut(key: string): boolean {
  const cur = lockouts.get(key);
  if (!cur) return false;
  if (cur.lockedUntil <= 0) return false;
  if (Date.now() >= cur.lockedUntil) {
    lockouts.delete(key);
    return false;
  }
  return true;
}

/** Record a failed attempt; returns true if now locked out. */
export function recordFailure(
  key: string,
  maxFails: number,
  lockMs: number
): boolean {
  const now = Date.now();
  let cur = lockouts.get(key);
  if (cur && cur.lockedUntil > 0 && now >= cur.lockedUntil) {
    lockouts.delete(key);
    cur = undefined;
  }
  if (!cur) {
    lockouts.set(key, { fails: 1, lockedUntil: 0 });
    return false;
  }
  if (cur.lockedUntil > 0 && now < cur.lockedUntil) {
    return true;
  }
  cur.fails += 1;
  if (cur.fails >= maxFails) {
    cur.lockedUntil = now + lockMs;
    return true;
  }
  return false;
}

export function clearFailures(key: string): void {
  lockouts.delete(key);
}

/**
 * Stable per-browser rate-limit subject from a server-signed httpOnly cookie.
 * Unsigned or forged values are ignored and replaced.
 *
 * `hadCookie` is false when the request omitted a valid cookie. Callers must
 * also apply a shared no-cookie bucket: otherwise dropping cookies mints a
 * brand-new subject on every request and bypasses per-browser limits.
 */
export async function browserRateSubject(): Promise<{
  subject: string;
  newCookie: string | null;
  hadCookie: boolean;
}> {
  const jar = await cookies();
  const existing = readSignedUuidCookie(jar.get(RATE_COOKIE)?.value);
  if (existing) {
    return { subject: `rl:${existing}`, newCookie: null, hadCookie: true };
  }
  if (!canSignCookies()) {
    return { subject: "rl:unsigned", newCookie: null, hadCookie: false };
  }
  const minted = crypto.randomUUID();
  const signed = signUuidCookie(minted);
  if (!signed) {
    return { subject: "rl:unsigned", newCookie: null, hadCookie: false };
  }
  return { subject: `rl:${minted}`, newCookie: signed, hadCookie: false };
}

export function rateCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  };
}

/** Hash a secret-ish token into a short rate-limit key (e.g. Anki hkey). */
export function hashSubject(prefix: string, value: string): string {
  let h = 0;
  for (let i = 0; i < value.length; i++) {
    h = (h * 31 + value.charCodeAt(i)) >>> 0;
  }
  return `${prefix}:${h.toString(16)}`;
}
