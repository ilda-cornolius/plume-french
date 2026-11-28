type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

type Lockout = { fails: number; lockedUntil: number };
const lockouts = new Map<string, Lockout>();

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

export function clientIp(request: Request): string {
  const xf = request.headers.get("x-forwarded-for");
  if (xf) {
    const first = xf.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  return "unknown";
}
