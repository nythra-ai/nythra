/**
 * Fixed-window counters in D1. One atomic upsert per hit, so parallel requests cannot
 * slip past the limit.
 */

export type RateLimitResult = { allowed: boolean; count: number; retryAfterSeconds: number };

export function windowStart(now: number, windowMs: number): number {
  return now - (now % windowMs);
}

export function rateLimitKey(scope: string, subject: string, now: number, windowMs: number): string {
  return `${scope}:${subject}:${windowStart(now, windowMs)}`;
}

export function evaluate(count: number, limit: number, now: number, windowMs: number): RateLimitResult {
  const resetAt = windowStart(now, windowMs) + windowMs;
  return {
    allowed: count <= limit,
    count,
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
  };
}

/**
 * Counts one hit for `subject` in `scope` and says whether it is within `limit` per `windowMs`.
 * `subject` must already be hashed when it identifies a person (email, IP).
 */
export async function hitRateLimit(
  db: D1Database,
  scope: string,
  subject: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<RateLimitResult> {
  const key = rateLimitKey(scope, subject, now, windowMs);
  const expiresAt = windowStart(now, windowMs) + windowMs;
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, count, expires_at) VALUES (?1, 1, ?2)
       ON CONFLICT(key) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
    .bind(key, expiresAt)
    .first<{ count: number }>();
  return evaluate(row?.count ?? Number.POSITIVE_INFINITY, limit, now, windowMs);
}

/** Drops counters whose window has passed. Cheap; called in the background. */
export async function pruneRateLimits(db: D1Database, now = Date.now()): Promise<void> {
  await db.prepare("DELETE FROM rate_limits WHERE expires_at < ?1").bind(now).run();
}
