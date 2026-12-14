import type { QuotaKind } from "@nythra/shared";
import type { Limits } from "./config";

export type QuotaCheck = { subject: string; limit: number };

/** Who is asking, for quota purposes. All ids are already hashed or internal. */
export type Requester =
  | { kind: "user"; userId: string; ipKey: string }
  | { kind: "guest"; guestKey: string | null; ipKey: string };

export const QUOTA_LABELS: Record<QuotaKind, string> = {
  messages: "Messages",
  research: "Research runs",
  uploads: "File uploads",
  shieldChecks: "Shield checks",
  designReviews: "Design reviews",
  tasks: "Tasks",
  visibilityChecks: "Visibility checks",
  marketData: "Price loads",
};

/** Per browser: everyone gets the same amounts (there are no visitor accounts). */
const BROWSER_LIMIT: Record<QuotaKind, (limits: Limits) => number> = {
  messages: (l) => l.user.messagesPerDay,
  research: (l) => l.user.researchPerDay,
  uploads: (l) => l.user.uploadsPerDay,
  shieldChecks: (l) => l.user.shieldChecksPerDay,
  designReviews: (l) => l.user.designReviewsPerDay,
  tasks: (l) => l.user.tasksPerDay,
  visibilityChecks: (l) => l.user.visibilityChecksPerDay,
  marketData: (l) => l.user.marketDataPerDay,
};

/** Per network, so clearing cookies or using many browsers does not multiply the allowance. */
const NETWORK_LIMIT: Record<QuotaKind, (limits: Limits) => number> = {
  messages: (l) => l.ip.messagesPerDay,
  research: (l) => l.ip.researchPerDay,
  uploads: (l) => l.ip.uploadsPerDay,
  shieldChecks: (l) => l.ip.shieldChecksPerDay,
  designReviews: (l) => l.ip.designReviewsPerDay,
  tasks: (l) => l.ip.tasksPerDay,
  visibilityChecks: (l) => l.ip.visibilityChecksPerDay,
  marketData: (l) => l.ip.marketDataPerDay,
};

/**
 * Every counter one request must pass: first the browser (what the meter shows), then the network. Pure, unit tested.
 * Operators signed in for the admin panel count as their browser too.
 */
export function quotaChecks(requester: Requester, kind: QuotaKind, limits: Limits): QuotaCheck[] {
  const browser = requester.kind === "user" ? `user:${requester.userId}` : requester.guestKey ? `guest:${requester.guestKey}` : null;
  const checks: QuotaCheck[] = [];
  if (browser) checks.push({ subject: browser, limit: BROWSER_LIMIT[kind](limits) });
  checks.push({ subject: `ip-guest:${requester.ipKey}`, limit: NETWORK_LIMIT[kind](limits) });
  return checks;
}

/** Adds one use for `subject`, unless that would pass `limit`. Atomic in D1. */
async function takeOne(db: D1Database, check: QuotaCheck, kind: string, day: string): Promise<boolean> {
  if (check.limit <= 0) return false;
  const row = await db
    .prepare(
      `INSERT INTO quota_usage (subject, kind, day, count) VALUES (?1, ?2, ?3, 1)
       ON CONFLICT(subject, kind, day) DO UPDATE SET count = count + 1 WHERE count < ?4
       RETURNING count`,
    )
    .bind(check.subject, kind, day, check.limit)
    .first<{ count: number }>();
  return row !== null;
}

async function giveBack(db: D1Database, subject: string, kind: string, day: string) {
  await db
    .prepare("UPDATE quota_usage SET count = count - 1 WHERE subject = ?1 AND kind = ?2 AND day = ?3 AND count > 0")
    .bind(subject, kind, day)
    .run();
}

export type QuotaResult = { ok: true } | { ok: false; failed: QuotaCheck; index: number };

/**
 * Takes one use from every check, or from none: if a later check fails, earlier ones are given back.
 * Parallel requests cannot pass a limit, because each counter only moves while below it.
 */
export async function consumeQuota(db: D1Database, kind: string, checks: QuotaCheck[], day: string): Promise<QuotaResult> {
  const taken: QuotaCheck[] = [];
  for (const [index, check] of checks.entries()) {
    if (!(await takeOne(db, check, kind, day))) {
      for (const done of taken) await giveBack(db, done.subject, kind, day);
      return { ok: false, failed: check, index };
    }
    taken.push(check);
  }
  return { ok: true };
}

/** Gives one use back on every check (the call never happened, e.g. the provider was down). */
export async function refundQuota(db: D1Database, kind: string, checks: QuotaCheck[], day: string) {
  for (const check of checks) await giveBack(db, check.subject, kind, day);
}

export async function usedToday(db: D1Database, subject: string, day: string): Promise<Map<string, number>> {
  const { results } = await db
    .prepare("SELECT kind, count FROM quota_usage WHERE subject = ?1 AND day = ?2")
    .bind(subject, day)
    .all<{ kind: string; count: number }>();
  return new Map(results.map((row) => [row.kind, row.count]));
}
