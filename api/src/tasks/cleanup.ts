import type { Bindings } from "../lib/config";
import { loadConfig } from "../lib/overrides";
import { pruneRateLimits } from "../lib/rate-limit";

/**
 * Daily housekeeping. Guest tasks hold a copy of a guest's conversation, and guests cannot use
 * "Delete all my data", so their tasks are deleted after a fixed number of days.
 */
export async function cleanUp(env: Bindings, now = Date.now()): Promise<void> {
  const { limits } = await loadConfig(env);
  const before = now - limits.tasks.guestRetentionDays * 24 * 60 * 60 * 1000;
  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM task_steps WHERE task_id IN (SELECT id FROM tasks WHERE owner LIKE 'guest:%' AND created_at < ?1)",
    ).bind(before),
    env.DB.prepare("DELETE FROM tasks WHERE owner LIKE 'guest:%' AND created_at < ?1").bind(before),
  ]);
  await pruneRateLimits(env.DB, now);
}
