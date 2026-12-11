import { Hono } from "hono";
import type { QuotaKind, QuotaMeter, StatusResponse } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { budgetMode, readBudget } from "../lib/budget";
import { requesterOf } from "../lib/gateway";
import { quotaChecks, QUOTA_LABELS, usedToday } from "../lib/quota";
import { isPaused } from "../lib/settings";
import { nextUtcMidnight, utcDay } from "../lib/time";

/** Quotas with a working feature behind them. A kind is listed here when its feature ships. */
export const LIVE_QUOTAS: QuotaKind[] = ["messages", "research", "uploads", "shieldChecks", "visibilityChecks", "designReviews", "tasks"];

export const status = new Hono<AppEnv>();

/** Paused? Low-power? What is left today? Shown honestly in the app. */
status.get("/status", async (c) => {
  const day = utcDay();
  const { config } = c.var;
  const [paused, budget, requester] = await Promise.all([isPaused(c.env.DB), readBudget(c.env.DB, day), requesterOf(c)]);

  const quotas: QuotaMeter[] = [];
  for (const kind of LIVE_QUOTAS) {
    const [own] = quotaChecks(requester, kind, config.limits);
    // A feature this person cannot use at all (limit 0, e.g. research for guests) is not shown as a meter.
    if (!own || own.limit <= 0) continue;
    const used = (await usedToday(c.env.DB, own.subject, day)).get(kind) ?? 0;
    quotas.push({ kind, label: QUOTA_LABELS[kind], used, limit: own.limit, remaining: Math.max(0, own.limit - used) });
  }

  return c.json<StatusResponse>({
    paused: paused.paused,
    mode: budgetMode(budget.spent_usd, budget.reserved_usd, config.limits.aiBudgetUsdPerDay, config.limits.aiCheaperModelAt),
    signedIn: requester.kind === "user",
    quotas,
    resetsAt: new Date(nextUtcMidnight()).toISOString(),
  });
});
