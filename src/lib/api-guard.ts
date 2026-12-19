import { NextResponse } from "next/server";
import { getIdentity } from "../../cursor/identity";
import {
  resolveOwner,
  resolveOwnerNoMint,
  type OwnerResolution,
} from "@/lib/owner";
import {
  browserRateSubject,
  clearFailures,
  hashSubject,
  isLockedOut,
  RATE_COOKIE,
  rateCookieOptions,
  rateLimitOk,
  recordFailure,
} from "@/lib/rate-limit";

const WINDOW_MS = 60_000;

function unauthorized(message = "Unauthorized"): NextResponse {
  return NextResponse.json(
    { error: message },
    { status: 401, headers: { "Cache-Control": "private, no-store" } }
  );
}

function tooMany(message = "Too many requests — try again shortly."): NextResponse {
  return NextResponse.json(
    { error: message },
    { status: 429, headers: { "Cache-Control": "private, no-store" } }
  );
}

function lockedOut(): NextResponse {
  return NextResponse.json(
    { error: "Too many failed attempts — try again later." },
    { status: 429, headers: { "Cache-Control": "private, no-store" } }
  );
}

export function isHosted(): boolean {
  return Boolean(process.env.CURSOR_APP_ID?.trim());
}

function isPaidOwner(owner: OwnerResolution): boolean {
  return (
    owner.ownerId.startsWith("cursor:") || owner.ownerId.startsWith("google:")
  );
}

function attachRateCookie(
  res: NextResponse,
  newCookie: string | null
): NextResponse {
  if (newCookie) {
    res.cookies.set(RATE_COOKIE, newCookie, rateCookieOptions());
  }
  return res;
}

/**
 * Paid LLM routes: never accept anonymous owners.
 * Require verified Cursor identity or a Google session.
 */
export async function requirePaidApiCaller(
  request: Request
): Promise<
  { ok: true; owner: OwnerResolution } | { ok: false; response: NextResponse }
> {
  const identity = await getIdentity(request);

  if (identity.verified) {
    const owner = await resolveOwner(request, { allowMint: false });
    if (!owner || !isPaidOwner(owner)) {
      return { ok: false, response: unauthorized("Sign in to continue.") };
    }
    if (!rateLimitOk(`llm:${owner.ownerId}`, 40, WINDOW_MS)) {
      return { ok: false, response: tooMany() };
    }
    return { ok: true, owner };
  }

  // Google Auth.js session without Cursor identity header
  const existing = await resolveOwnerNoMint(request);
  if (existing && existing.ownerId.startsWith("google:")) {
    if (!rateLimitOk(`llm:${existing.ownerId}`, 40, WINDOW_MS)) {
      return { ok: false, response: tooMany() };
    }
    return { ok: true, owner: existing };
  }

  return { ok: false, response: unauthorized("Sign in to use AI features.") };
}

/**
 * Same paid gate, but unsigned public visitors may still use on-device
 * fallbacks (local rewrite / gloss / chat). Gemini stays signed-in only.
 */
export async function resolvePracticeCaller(
  request: Request
): Promise<
  | { paid: true; owner: OwnerResolution; newRateCookie: string | null }
  | { paid: false; newRateCookie: string | null }
  | { paid: false; response: NextResponse }
> {
  const paid = await requirePaidApiCaller(request);
  if (paid.ok) {
    return { paid: true, owner: paid.owner, newRateCookie: null };
  }
  if (paid.response.status === 429) {
    return { paid: false, response: paid.response };
  }

  const { subject, newCookie } = await browserRateSubject();
  if (!rateLimitOk(`local:${subject}`, 30, WINDOW_MS)) {
    return {
      paid: false,
      response: attachRateCookie(tooMany(), newCookie),
    };
  }
  return { paid: false, newRateCookie: newCookie };
}

/**
 * Conversation storage: rate-limit by owner / signed browser cookie.
 * Anonymous owners are accepted only with a server-signed cookie.
 */
export async function requireConversationCaller(
  request: Request,
  opts: { write: boolean }
): Promise<
  | { ok: true; owner: OwnerResolution; newRateCookie: string | null }
  | { ok: false; response: NextResponse }
> {
  const max = opts.write ? 20 : 60;
  const { subject, newCookie } = await browserRateSubject();

  if (!rateLimitOk(`conv:rl:${subject}`, max, WINDOW_MS)) {
    return {
      ok: false,
      response: attachRateCookie(tooMany(), newCookie),
    };
  }

  // Mint only server-signed anonymous cookies so visitors cannot forge owner IDs.
  const owner = await resolveOwner(request, {
    allowMint: true,
    clientKey: subject,
  });
  if (!owner) {
    return {
      ok: false,
      response: attachRateCookie(
        isHosted()
          ? unauthorized("Sign in to save conversations.")
          : tooMany("Too many new sessions from this browser."),
        newCookie
      ),
    };
  }

  if (!rateLimitOk(`conv:owner:${owner.ownerId}`, max, WINDOW_MS)) {
    return {
      ok: false,
      response: attachRateCookie(tooMany(), newCookie),
    };
  }

  if (owner.ownerId.startsWith("anon:") && opts.write) {
    if (!rateLimitOk(`conv:anon-write:${subject}`, 10, WINDOW_MS)) {
      return {
        ok: false,
        response: attachRateCookie(tooMany(), newCookie),
      };
    }
  }

  return { ok: true, owner, newRateCookie: newCookie };
}

/**
 * Anki connect: require a signed-in caller when hosted; rate-limit + lockout
 * by owner / browser cookie (never client IP headers).
 */
export async function guardAnkiConnect(
  request: Request
): Promise<
  | { ok: true; key: string; newRateCookie: string | null }
  | { ok: false; response: NextResponse }
> {
  const identity = await getIdentity(request);
  const { subject, newCookie } = await browserRateSubject();

  let keyBase = subject;
  if (identity.verified) {
    keyBase = `cursor:${identity.sub}`;
  } else {
    const existing = await resolveOwnerNoMint(request);
    if (existing && isPaidOwner(existing)) {
      keyBase = existing.ownerId;
    } else if (isHosted()) {
      return {
        ok: false,
        response: attachRateCookie(
          unauthorized("Sign in to connect AnkiWeb."),
          newCookie
        ),
      };
    }
  }

  const failKey = `anki:connect:fail:${keyBase}`;
  if (isLockedOut(failKey)) {
    return { ok: false, response: attachRateCookie(lockedOut(), newCookie) };
  }
  if (!rateLimitOk(`anki:connect:rate:${keyBase}`, 5, 15 * 60_000)) {
    return {
      ok: false,
      response: attachRateCookie(
        tooMany("Too many login attempts."),
        newCookie
      ),
    };
  }
  return { ok: true, key: failKey, newRateCookie: newCookie };
}

export function noteAnkiConnectFailure(key: string): NextResponse | null {
  if (recordFailure(key, 5, 30 * 60_000)) {
    return lockedOut();
  }
  return null;
}

export function noteAnkiConnectSuccess(key: string): void {
  clearFailures(key);
}

/**
 * Anki add-notes / sync: expensive — rate-limit by Anki session or browser cookie.
 */
export async function guardAnkiHeavy(
  kind: "add" | "sync",
  sessionKey: string | null
): Promise<
  | { ok: true; newRateCookie: string | null }
  | { ok: false; response: NextResponse }
> {
  const { subject, newCookie } = await browserRateSubject();
  const base = sessionKey
    ? hashSubject(`anki:${kind}`, sessionKey)
    : `anki:${kind}:${subject}`;

  const hourlyMax = kind === "sync" ? 20 : 10;
  if (!rateLimitOk(`${base}:hour`, hourlyMax, 60 * 60_000)) {
    return {
      ok: false,
      response: attachRateCookie(
        tooMany(
          kind === "sync"
            ? "Sync limit reached — try again later."
            : "Upload limit reached — try again later."
        ),
        newCookie
      ),
    };
  }
  if (!rateLimitOk(`${base}:burst`, kind === "sync" ? 4 : 3, WINDOW_MS)) {
    return {
      ok: false,
      response: attachRateCookie(tooMany(), newCookie),
    };
  }
  return { ok: true, newRateCookie: newCookie };
}

/** @deprecated use guardAnkiHeavy — kept name for call sites */
export async function guardAnkiAddNotes(
  _request: Request,
  sessionKey: string | null = null
): Promise<
  | { ok: true; newRateCookie: string | null }
  | { ok: false; response: NextResponse }
> {
  return guardAnkiHeavy("add", sessionKey);
}

/** Reject non-JSON POSTs (basic CSRF hardening for cookie-auth routes). */
export function requireJsonContentType(request: Request): NextResponse | null {
  const ct = request.headers.get("content-type") || "";
  if (!ct.toLowerCase().includes("application/json")) {
    return NextResponse.json(
      { error: "Content-Type must be application/json" },
      { status: 415 }
    );
  }
  return null;
}

/** Cap raw JSON body size before parse (bytes). */
export async function readJsonBodyCapped(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; json: unknown } | { ok: false; response: NextResponse }> {
  const raw = await request.text();
  if (raw.length > maxBytes) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Request body too large" },
        { status: 413 }
      ),
    };
  }
  try {
    return { ok: true, json: raw ? JSON.parse(raw) : null };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid JSON" }, { status: 400 }),
    };
  }
}

export { attachRateCookie };
