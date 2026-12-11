import type { Context } from "hono";
import type { AppEnv } from "./app-env";

/**
 * Whose data: the browser, "guest:<hashed browser cookie>". There are no visitor accounts; a browser's
 * data is kept while it keeps using Nythra and deleted after LIMITS.tasks.inactiveDays without a visit.
 * (Rows made before that decision may still say "user:<id>".)
 */
export type Owner = { owner: string; userId: string | null };

export async function ownerOf(c: Context<AppEnv>): Promise<Owner | null> {
  return ownerKey(c) ? { owner: ownerKey(c)!, userId: null } : null;
}

/** The current browser's owner key, or null (only without a session secret). */
export function ownerKey(c: Context<AppEnv>): string | null {
  return c.var.guestKey ? `guest:${c.var.guestKey}` : null;
}

export const isGuestOwner = (owner: string) => owner.startsWith("guest:");

export const NO_OWNER = "Nythra could not tell who you are. Reload the page (cookies must be on) and try again.";

/** Notes that a browser used Nythra (at most one write every six hours per browser). */
export async function touchBrowser(db: D1Database, owner: string, now: number) {
  await db
    .prepare(
      `INSERT INTO browsers (owner, last_seen_at) VALUES (?1, ?2)
       ON CONFLICT(owner) DO UPDATE SET last_seen_at = excluded.last_seen_at WHERE browsers.last_seen_at < excluded.last_seen_at - 21600000`,
    )
    .bind(owner, now)
    .run();
}
