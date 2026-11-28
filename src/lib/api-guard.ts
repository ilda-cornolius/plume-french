import { NextResponse } from "next/server";
import { getIdentity } from "../../cursor/identity";
import { resolveOwner, type OwnerResolution } from "@/lib/owner";
import {
  clearFailures,
  clientIp,
  isLockedOut,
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

/**
 * Gate paid LLM routes: require a verified Cursor viewer when hosted,
 * otherwise resolve a local owner; always apply a per-owner rate limit.
 */
export async function requirePaidApiCaller(
  request: Request
): Promise<
  { ok: true; owner: OwnerResolution } | { ok: false; response: NextResponse }
> {
  const identity = await getIdentity(request);

  if (isHosted() && !identity.verified) {
    return { ok: false, response: unauthorized() };
  }

  const owner = await resolveOwner(request, {
    allowMint: !isHosted(),
    clientKey: clientIp(request),
  });
  if (!owner) {
    return { ok: false, response: unauthorized("Sign in to continue.") };
  }
  if (!rateLimitOk(`llm:${owner.ownerId}`, 40, WINDOW_MS)) {
    return { ok: false, response: tooMany() };
  }

  return { ok: true, owner };
}

/**
 * Conversation storage gates:
 * - Never mint unlimited anonymous owners: minting is capped per IP (3/hour).
 * - Rate-limit reads/writes by IP and owner.
 * - Hosted anon writes get an extra tight burst cap.
 */
export async function requireConversationCaller(
  request: Request,
  opts: { write: boolean }
): Promise<
  { ok: true; owner: OwnerResolution } | { ok: false; response: NextResponse }
> {
  const ip = clientIp(request);
  const max = opts.write ? 20 : 60;
  if (!rateLimitOk(`conv:ip:${ip}`, max, WINDOW_MS)) {
    return { ok: false, response: tooMany() };
  }

  const owner = await resolveOwner(request, {
    allowMint: true,
    clientKey: ip,
  });
  if (!owner) {
    return {
      ok: false,
      response: tooMany("Too many new sessions from this network."),
    };
  }
  if (!rateLimitOk(`conv:owner:${owner.ownerId}`, max, WINDOW_MS)) {
    return { ok: false, response: tooMany() };
  }
  if (isHosted() && owner.ownerId.startsWith("anon:") && opts.write) {
    if (!rateLimitOk(`conv:anon-write:${ip}`, 10, WINDOW_MS)) {
      return { ok: false, response: tooMany() };
    }
  }
  return { ok: true, owner };
}

/**
 * Anki connect: IP rate limit + failure lockout (credential stuffing / spray).
 */
export function guardAnkiConnect(
  request: Request
): { ok: true; key: string } | { ok: false; response: NextResponse } {
  const ip = clientIp(request);
  const failKey = `anki:connect:fail:${ip}`;
  if (isLockedOut(failKey)) {
    return { ok: false, response: lockedOut() };
  }
  // 5 attempts per 15 minutes (success or failure)
  if (!rateLimitOk(`anki:connect:rate:${ip}`, 5, 15 * 60_000)) {
    return { ok: false, response: tooMany("Too many login attempts.") };
  }
  return { ok: true, key: failKey };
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
 * Anki add-notes: expensive download+upload — tight per-IP rate limit.
 */
export function guardAnkiAddNotes(
  request: Request
): { ok: true } | { ok: false; response: NextResponse } {
  const ip = clientIp(request);
  if (!rateLimitOk(`anki:add:${ip}`, 10, 60 * 60_000)) {
    return {
      ok: false,
      response: tooMany("Upload limit reached — try again later."),
    };
  }
  if (!rateLimitOk(`anki:add:burst:${ip}`, 3, WINDOW_MS)) {
    return { ok: false, response: tooMany() };
  }
  return { ok: true };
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
