import type { Bindings } from "../lib/config";
import { loadConfig } from "../lib/overrides";
import { pruneRateLimits } from "../lib/rate-limit";

/**
 * Daily housekeeping. There are no visitor accounts: a browser's data stays while the browser keeps
 * using Nythra, and everything it made is deleted once it has not been seen for `tasks.inactiveDays`.
 * Rows from before last-seen was recorded count as unseen once they are that old.
 */
export async function cleanUp(env: Bindings, now = Date.now()): Promise<void> {
  const { limits } = await loadConfig(env);
  const before = now - limits.tasks.inactiveDays * 24 * 60 * 60 * 1000;
  const stale = (column = "owner", age = "created_at") => `${column} NOT IN (SELECT owner FROM browsers WHERE last_seen_at >= ?1) AND ${age} < ?1`;
  const db = env.DB;
  await db.batch([
    db.prepare(`DELETE FROM task_steps WHERE task_id IN (SELECT id FROM tasks WHERE ${stale()})`).bind(before),
    db.prepare(`DELETE FROM tasks WHERE ${stale()}`).bind(before),
    db.prepare(`DELETE FROM watcher_snapshots WHERE watcher_id IN (SELECT id FROM watchers WHERE ${stale()})`).bind(before),
    db.prepare(`DELETE FROM watcher_events WHERE ${stale()}`).bind(before),
    db.prepare(`DELETE FROM watchers WHERE ${stale()}`).bind(before),
    db.prepare(`DELETE FROM shares WHERE ${stale()}`).bind(before),
    db.prepare(`DELETE FROM library_items WHERE ${stale()}`).bind(before),
    db.prepare(`DELETE FROM messages WHERE ${stale()}`).bind(before),
    db.prepare(`DELETE FROM conversations WHERE ${stale("owner", "updated_at")}`).bind(before),
    db.prepare(`DELETE FROM browser_prefs WHERE ${stale("owner", "updated_at")}`).bind(before),
    db.prepare(`DELETE FROM reports WHERE ${stale()}`).bind(before),
    db.prepare(`DELETE FROM recipes WHERE ${stale("owner", "updated_at")}`).bind(before),
    db.prepare(`DELETE FROM memories WHERE ${stale("owner", "updated_at")}`).bind(before),
    db.prepare("DELETE FROM browsers WHERE last_seen_at < ?1").bind(before),
  ]);
  await pruneRateLimits(db, now);
}

/** The daily housekeeping run: the first 15-minute slot after 03:00 UTC (one cron trigger does both jobs). */
export function isHousekeepingRun(scheduledTime: number) {
  const at = new Date(scheduledTime);
  return at.getUTCHours() === 3 && at.getUTCMinutes() < 15;
}
