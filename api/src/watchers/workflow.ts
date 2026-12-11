import { WorkflowEntrypoint } from "cloudflare:workers";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import type { Bindings } from "../lib/config";
import type { WatchContext, WatchParams } from "./run";
import { beginCheck, checkTarget, reportCheck } from "./run";

/**
 * One scheduled check of one watcher (Cloudflare Workflows): begin, one step per page, report.
 * Each step has its own CPU time and subrequests; state lives in D1.
 */
export class WatchWorkflow extends WorkflowEntrypoint<Bindings, WatchParams> {
  async run(event: Readonly<WorkflowEvent<WatchParams>>, step: WorkflowStep): Promise<void> {
    const params = event.payload;
    const ctx: WatchContext = { env: this.env, waitUntil: (promise) => this.ctx.waitUntil(promise) };
    const retry = { retries: { limit: 2, delay: "5 seconds" as const, backoff: "exponential" as const }, timeout: "5 minutes" as const };
    try {
      const targets = await step.do("begin", retry, () => beginCheck(ctx, params));
      if (!targets.length) return;
      for (let index = 0; index < targets.length; index++) {
        await step.do(`check-${index}`, retry, async () => ({ error: await checkTarget(ctx, params, targets[index]!) }));
      }
      await step.do("report", retry, async () => {
        await reportCheck(ctx, params);
        return { ok: true };
      });
    } catch (error) {
      console.error("Watcher check failed", error);
      // Release the watcher so the next dispatch can try again.
      await step.do("release", async () => {
        await this.env.DB.prepare("UPDATE watchers SET running_since = NULL, last_result = 'Failed: the check stopped because of an error.' WHERE id = ?1 AND running_since = ?2")
          .bind(params.watcherId, params.claimedAt)
          .run();
        return { ok: true };
      });
    }
  }
}

/**
 * Starts checks for watchers that are due (cron, every 15 minutes), a few at a time and oldest
 * first, so one cron spreads the work over all watchers. A claimed watcher is not started twice.
 */
export async function dispatchDue(env: Bindings, perRun: number, now = Date.now(), onlyId?: string): Promise<number> {
  const stale = now - 30 * 60_000;
  const { results } = await env.DB.prepare(
    `SELECT id FROM watchers WHERE status = 'active' AND next_run_at <= ?1 AND (running_since IS NULL OR running_since < ?2)
       ${onlyId ? "AND id = ?4" : ""} ORDER BY next_run_at LIMIT ?3`,
  )
    .bind(now, stale, perRun, ...(onlyId ? [onlyId] : []))
    .all<{ id: string }>();
  let started = 0;
  for (const { id } of results) {
    const claim = await env.DB.prepare("UPDATE watchers SET running_since = ?1 WHERE id = ?2 AND (running_since IS NULL OR running_since < ?3)")
      .bind(now, id, stale)
      .run();
    if (!claim.meta.changes) continue;
    try {
      await env.WATCH.create({ id: `watch_${id}_${now}`, params: { watcherId: id, claimedAt: now } });
      started++;
    } catch (error) {
      console.error("Watcher check could not start", error);
      await env.DB.prepare("UPDATE watchers SET running_since = NULL WHERE id = ?1 AND running_since = ?2").bind(id, now).run();
    }
  }
  return started;
}
