import { NextResponse } from "next/server";
import { OWNER_COOKIE, type OwnerResolution } from "@/lib/owner";
import { RATE_COOKIE, rateCookieOptions } from "@/lib/rate-limit";

export function jsonWithOwner(
  body: unknown,
  owner: OwnerResolution,
  init?: { status?: number; newRateCookie?: string | null }
): NextResponse {
  const res = NextResponse.json(body, {
    status: init?.status ?? 200,
    headers: { "Cache-Control": "private, no-store" },
  });
  if (owner.newOwnerCookie) {
    res.cookies.set(OWNER_COOKIE, owner.newOwnerCookie, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      secure: process.env.NODE_ENV === "production",
    });
  }
  if (init?.newRateCookie) {
    res.cookies.set(RATE_COOKIE, init.newRateCookie, rateCookieOptions());
  }
  return res;
}
