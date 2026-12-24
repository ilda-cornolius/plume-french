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
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

function paidLlmAllowed(ownerId: string): boolean {
  return (
    rateLimitOk(`llm:${ownerId}`, 12, WINDOW_MS) &&
    rateLimitOk(`llm:hour:${ownerId}`, 60, HOUR_MS) &&
    rateLimitOk(`llm:day:${ownerId}`, 150, DAY_MS) &&
    rateLimitOk("llm:global:hour", 200, HOUR_MS) &&
    rateLimitOk("llm:global:day", 800, DAY_MS)
  );
}

/** Consume one paid-model slot. Call only when a Gemini/Groq/OpenAI request will run. */
export function consumePaidLlmQuota(ownerId: string): boolean {
  return paidLlmAllowed(ownerId);
}

/** Bound on-device replies for a signed-in caller after the paid model is unavailable. */
export function consumePaidLocalQuota(ownerId: string): boolean {
  return localPracticeAllowed(`paid:${ownerId}`, true);
}

function localPracticeAllowed(subject: string, hadCookie: boolean): boolean {
  if (!hadCookie && !rateLimitOk("local:nocookie", 20, WINDOW_MS)) {
    return false;
  }
  return (
    rateLimitOk(`local:${subject}`, 30, WINDOW_MS) &&
    rateLimitOk("local:global", 180, WINDOW_MS)
  );
}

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
  return Boolean(
    process.env.CURSOR_APP_ID?.trim() || process.env.VERCEL?.trim()
  );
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
 * Paid LLM identity: never accept anonymous owners.
 * Require verified Cursor identity or a Google session.
 * Quota is consumed later, only when a paid model call actually runs.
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
    return { ok: true, owner };
  }

  // Google Auth.js session without Cursor identity header
  const existing = await resolveOwnerNoMint(request);
  if (existing && existing.ownerId.startsWith("google:")) {
    return { ok: true, owner: existing };
  }

  return { ok: false, response: unauthorized("Sign in to use AI features.") };
}

/**
 * Same paid identity gate, but unsigned public visitors may still use on-device
 * fallbacks (local rewrite / gloss / chat). Gemini stays signed-in only.
 * Identifying a signed-in caller does not spend paid-model quota.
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

  const { subject, newCookie, hadCookie } = await browserRateSubject();
  if (!localPracticeAllowed(subject, hadCookie)) {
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
  const { subject, newCookie, hadCookie } = await browserRateSubject();

  if (!hadCookie) {
    const nocookieMax = opts.write ? 40 : 90;
    if (!rateLimitOk("conv:nocookie", nocookieMax, WINDOW_MS)) {
      return {
        ok: false,
        response: attachRateCookie(tooMany(), newCookie),
      };
    }
  }

  if (!rateLimitOk(`conv:global:${opts.write ? "write" : "read"}`, opts.write ? 200 : 600, WINDOW_MS)) {
    return {
      ok: false,
      response: attachRateCookie(tooMany(), newCookie),
    };
  }

  if (!rateLimitOk(`conv:rl:${subject}`, max, WINDOW_MS)) {
    return {
      ok: false,
      response: attachRateCookie(tooMany(), newCookie),
    };
  }

  // Mint only server-signed anonymous cookies so visitors cannot forge owner IDs.
  // Cookieless requests share one mint bucket so dropping cookies cannot farm owners.
  const owner = await resolveOwner(request, {
    allowMint: true,
    clientKey: hadCookie ? subject : "nocookie",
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
 * Anki connect: rate-limit + lockout by Anki username, browser cookie, and
 * signed-in owner when present (never client IP headers).
 * Public visitors may connect without Google/Cursor sign-in; the Anki session
 * stays in an encrypted browser cookie with username + browser lockouts.
 */
export async function guardAnkiConnect(
  request: Request,
  username: string
): Promise<
  | { ok: true; keys: string[]; newRateCookie: string | null }
  | { ok: false; response: NextResponse }
> {
  const identity = await getIdentity(request);
  const { subject, newCookie, hadCookie } = await browserRateSubject();
  const userKey = hashSubject("anki-user", username.trim().toLowerCase());

  let ownerKey: string | null = null;
  if (identity.verified) {
    ownerKey = `cursor:${identity.sub}`;
  } else {
    const existing = await resolveOwnerNoMint(request);
    if (existing && isPaidOwner(existing)) {
      ownerKey = existing.ownerId;
    }
  }

  const failKeys = [
    `anki:connect:fail:user:${userKey}`,
    `anki:connect:fail:browser:${subject}`,
    ...(ownerKey ? [`anki:connect:fail:owner:${ownerKey}`] : []),
  ];
  if (failKeys.some((key) => isLockedOut(key))) {
    return { ok: false, response: attachRateCookie(lockedOut(), newCookie) };
  }

  if (!hadCookie && !rateLimitOk("anki:connect:nocookie", 6, 15 * 60_000)) {
    return {
      ok: false,
      response: attachRateCookie(
        tooMany("Too many login attempts."),
        newCookie
      ),
    };
  }
  if (
    !rateLimitOk(`anki:connect:rate:user:${userKey}`, 5, 15 * 60_000) ||
    !rateLimitOk(`anki:connect:rate:browser:${subject}`, 5, 15 * 60_000) ||
    (ownerKey &&
      !rateLimitOk(`anki:connect:rate:owner:${ownerKey}`, 5, 15 * 60_000)) ||
    !rateLimitOk("anki:connect:rate:global", 20, 15 * 60_000)
  ) {
    return {
      ok: false,
      response: attachRateCookie(
        tooMany("Too many login attempts."),
        newCookie
      ),
    };
  }
  return { ok: true, keys: failKeys, newRateCookie: newCookie };
}

export function noteAnkiConnectFailure(keys: string[]): NextResponse | null {
  let locked = false;
  for (const key of keys) {
    if (recordFailure(key, 5, 30 * 60_000)) locked = true;
  }
  return locked ? lockedOut() : null;
}

export function noteAnkiConnectSuccess(keys: string[]): void {
  for (const key of keys) clearFailures(key);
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
  const { subject, newCookie, hadCookie } = await browserRateSubject();
  if (!hadCookie && !rateLimitOk(`anki:${kind}:nocookie`, 8, WINDOW_MS)) {
    return {
      ok: false,
      response: attachRateCookie(tooMany(), newCookie),
    };
  }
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
