import { cookies } from "next/headers";
import { getIdentity } from "../../cursor/identity";
import { auth } from "@/auth";
import { rateLimitOk } from "@/lib/rate-limit";

export const OWNER_COOKIE = "plume_owner";

export type OwnerResolution = {
  ownerId: string;
  /** Set on the response when a new anonymous cookie was minted */
  newOwnerCookie: string | null;
  label: string;
};

export type ResolveOwnerOptions = {
  /** When false, never mint a new anonymous owner (default true for local). */
  allowMint?: boolean;
  /** IP / network key used to cap anonymous minting. */
  clientKey?: string;
};

const MINT_MAX_PER_HOUR = 3;

/**
 * Resolve who owns conversation data without minting a new anon cookie.
 * Returns null when nothing identifies the caller.
 */
export async function resolveOwnerNoMint(
  request: Request
): Promise<OwnerResolution | null> {
  const identity = await getIdentity(request);
  if (identity.verified) {
    const label =
      identity.kind === "person"
        ? identity.name || identity.email || "Signed in"
        : identity.name || "API key";
    return {
      ownerId: `cursor:${identity.sub}`,
      newOwnerCookie: null,
      label,
    };
  }

  try {
    const session = await auth();
    if (session?.user?.id) {
      return {
        ownerId: `google:${session.user.id}`,
        newOwnerCookie: null,
        label: session.user.name || session.user.email || "Google",
      };
    }
    if (session?.user?.email) {
      return {
        ownerId: `google:${session.user.email}`,
        newOwnerCookie: null,
        label: session.user.name || session.user.email,
      };
    }
  } catch {
    // auth may be unconfigured
  }

  const jar = await cookies();
  const existing = jar.get(OWNER_COOKIE)?.value;
  if (existing && /^[0-9a-f-]{36}$/i.test(existing)) {
    return {
      ownerId: `anon:${existing}`,
      newOwnerCookie: null,
      label: "This browser",
    };
  }

  return null;
}

/**
 * Resolve who owns conversation data:
 * 1) Cursor app identity (hosted private/team)
 * 2) Google Auth.js session
 * 3) Durable anonymous cookie (optionally minted under an IP cap)
 */
export async function resolveOwner(
  request: Request,
  opts: ResolveOwnerOptions = {}
): Promise<OwnerResolution | null> {
  const existing = await resolveOwnerNoMint(request);
  if (existing) return existing;

  const allowMint = opts.allowMint !== false;
  if (!allowMint) return null;

  const mintKey = `owner:mint:${opts.clientKey || "unknown"}`;
  if (!rateLimitOk(mintKey, MINT_MAX_PER_HOUR, 60 * 60_000)) {
    return null;
  }

  const minted = crypto.randomUUID();
  return {
    ownerId: `anon:${minted}`,
    newOwnerCookie: minted,
    label: "This browser",
  };
}
