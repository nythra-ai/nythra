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
};

const USER_LIMIT: Record<QuotaKind, (limits: Limits) => number> = {
  messages: (l) => l.user.messagesPerDay,
  research: (l) => l.user.researchPerDay,
  uploads: (l) => l.user.uploadsPerDay,
  shieldChecks: (l) => l.user.shieldChecksPerDay,
  designReviews: (l) => l.user.designReviewsPerDay,
  tasks: (l) => l.user.tasksPerDay,
  visibilityChecks: (l) => l.user.visibilityChecksPerDay,
};

/** Guests may only send messages; everything else needs an account. */
const GUEST_LIMIT: Record<QuotaKind, (limits: Limits) => number> = {
  messages: (l) => l.guest.messagesPerDay,
  research: () => 0,
  uploads: () => 0,
  shieldChecks: () => 0,
  designReviews: () => 0,
  tasks: (l) => l.guest.tasksPerDay,
  visibilityChecks: () => 0,
};

/** Per network, for guests: only messages and tasks are open to them. */
const GUEST_IP_LIMIT: Partial<Record<QuotaKind, (limits: Limits) => number>> = {
  messages: (l) => l.ip.guestMessagesPerDay,
  tasks: (l) => l.ip.guestTasksPerDay,
};

/**
 * Every counter one request must pass, first the person, then the network. Pure, unit tested.
 * The person's own counter comes first: it is what the UI meter shows.
 */
export function quotaChecks(requester: Requester, kind: QuotaKind, limits: Limits): QuotaCheck[] {
  if (requester.kind === "user") {
    const checks: QuotaCheck[] = [{ subject: `user:${requester.userId}`, limit: USER_LIMIT[kind](limits) }];
    if (kind === "messages") checks.push({ subject: `ip:${requester.ipKey}`, limit: limits.ip.messagesPerDay });
    return checks;
  }
  const limit = GUEST_LIMIT[kind](limits);
  const checks: QuotaCheck[] = [];
  if (requester.guestKey) checks.push({ subject: `guest:${requester.guestKey}`, limit });
  checks.push({ subject: `ip-guest:${requester.ipKey}`, limit: GUEST_IP_LIMIT[kind]?.(limits) ?? 0 });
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
