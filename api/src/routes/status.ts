import { Hono } from "hono";
import { WORKSPACE_IDS, WORKSPACE_INFO } from "@nythra/shared";
import type { Incident, PublicStatusResponse, QuotaKind, QuotaMeter, StatusResponse, WorkspaceState } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { budgetMode, readBudget } from "../lib/budget";
import { requesterOf } from "../lib/gateway";
import { quotaChecks, QUOTA_LABELS, usedToday } from "../lib/quota";
import { isPaused } from "../lib/settings";
import { nextUtcMidnight, shiftDay, utcDay } from "../lib/time";

/** Quotas with a working feature behind them. A kind is listed here when its feature ships. */
export const LIVE_QUOTAS: QuotaKind[] = ["messages", "research", "uploads", "shieldChecks", "visibilityChecks", "designReviews", "tasks", "marketData"];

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

type Mode = PublicStatusResponse["mode"];
type Keys = { ai: boolean; search: boolean; google: boolean; marketData: boolean };

/** What each workspace can do right now, from Pause, the budget mode and which provider keys are set. Pure. */
export function workspaceStates(paused: boolean, mode: Mode, keys: Keys): WorkspaceState[] {
  const aiNote = mode === "low-power" ? "The daily AI budget is used up: answers come from a free model until 00:00 UTC." : mode === "cheaper" ? "Most of today's AI budget is used: a cheaper model answers." : null;
  const state = (id: (typeof WORKSPACE_IDS)[number]): Omit<WorkspaceState, "id" | "name"> => {
    switch (id) {
      case "research":
        if (paused) return { state: "unavailable", note: "Paused by the operators: no new research runs." };
        if (!keys.ai || !keys.search) return { state: "unavailable", note: "Not configured on this server." };
        return { state: aiNote ? "degraded" : "operational", note: aiNote };
      case "files":
        if (paused || !keys.ai) return { state: "degraded", note: "Files still open and compare in your browser; questions about numbers need the AI and are off." };
        return { state: aiNote ? "degraded" : "operational", note: aiNote };
      case "watchers":
        if (paused) return { state: "degraded", note: "Checks are put off while Nythra is paused." };
        return { state: aiNote ? "degraded" : "operational", note: aiNote };
      case "shield":
      case "quantum":
        return { state: "operational", note: null };
      case "trade":
        return keys.marketData
          ? { state: "operational", note: null }
          : { state: "degraded", note: "Nythra's own price data is not available on this server; CSV files, your own data key and the public records work." };
      case "visibility":
        return keys.google ? { state: "operational", note: null } : { state: "degraded", note: "Speed (PageSpeed Insights) is not available on this server yet; the other checks work." };
      case "studio":
        if (paused || !keys.ai) return { state: "degraded", note: "Design Review is off; Slop Check works (it uses no AI)." };
        return { state: aiNote ? "degraded" : "operational", note: aiNote };
    }
  };
  return WORKSPACE_IDS.filter((id) => WORKSPACE_INFO[id].live).map((id) => ({ id, name: WORKSPACE_INFO[id].name, ...state(id) }));
}

/** Pause periods from the audit log and days the AI budget ran out, newest first. Pure. */
export function incidentsFrom(events: { action: string; created_at: number }[], spentDays: { day: string; spent_usd: number }[], limitUsd: number): Incident[] {
  const incidents: Incident[] = [];
  let open: number | null = null;
  for (const event of [...events].sort((a, b) => a.created_at - b.created_at)) {
    if (event.action === "admin.pause" && open === null) open = event.created_at;
    else if (event.action === "admin.unpause" && open !== null) {
      incidents.push({ kind: "paused", title: "Paused by the operators", start: new Date(open).toISOString(), end: new Date(event.created_at).toISOString() });
      open = null;
    }
  }
  if (open !== null) incidents.push({ kind: "paused", title: "Paused by the operators", start: new Date(open).toISOString(), end: null });
  for (const row of spentDays) {
    if (row.spent_usd >= limitUsd) incidents.push({ kind: "low-power", title: "Daily AI budget used up (low-power mode)", start: `${row.day}T00:00:00.000Z`, end: `${shiftDay(row.day, 1)}T00:00:00.000Z` });
  }
  return incidents.sort((a, b) => (a.start < b.start ? 1 : -1)).slice(0, 20);
}

/** Public: no session needed, nothing personal in it. */
status.get("/status/public", async (c) => {
  const { config } = c.var;
  const db = c.env.DB;
  const day = utcDay();
  const since = Date.now() - 30 * 86_400_000;
  const started = Date.now();
  const databaseMs = await db
    .prepare("SELECT 1")
    .first()
    .then(() => Date.now() - started)
    .catch(() => null);
  const [paused, budget, events, days] = await Promise.all([
    isPaused(db),
    readBudget(db, day),
    db.prepare("SELECT action, created_at FROM audit_log WHERE action IN ('admin.pause', 'admin.unpause') AND created_at >= ?1").bind(since).all<{ action: string; created_at: number }>(),
    db.prepare("SELECT day, spent_usd FROM budget_days WHERE day >= ?1").bind(shiftDay(day, -29)).all<{ day: string; spent_usd: number }>(),
  ]);
  const mode = budgetMode(budget.spent_usd, budget.reserved_usd, config.limits.aiBudgetUsdPerDay, config.limits.aiCheaperModelAt);
  // A Pause older than 30 days still counts as the start of the current one.
  const pauseEvents = paused.paused && paused.since && paused.since < since ? [{ action: "admin.pause", created_at: paused.since }, ...events.results] : events.results;
  return c.json<PublicStatusResponse>({
    api: { ok: databaseMs !== null, version: c.env.APP_VERSION, databaseMs },
    paused: paused.paused,
    pausedSince: paused.since ? new Date(paused.since).toISOString() : null,
    mode,
    workspaces: workspaceStates(paused.paused, mode, { ai: Boolean(config.openRouterKey), search: Boolean(config.tavilyKey), google: Boolean(config.googleApiKey), marketData: Boolean(config.twelveDataKey) }),
    incidents: incidentsFrom(pauseEvents, days.results, config.limits.aiBudgetUsdPerDay),
    checkedAt: new Date().toISOString(),
  });
});
