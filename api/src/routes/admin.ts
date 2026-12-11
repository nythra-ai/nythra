import { Hono } from "hono";
import type {
  AdminOverview,
  AdminTestAiResponse,
  AdminTestSearchResponse,
  CostRow,
} from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { auditStatement } from "../lib/audit";
import { budgetMode, readBudget } from "../lib/budget";
import { GateError, gateOf, startAi } from "../lib/gateway";
import { fail, readJson } from "../lib/http";
import { isPaused, setPausedStatement } from "../lib/settings";
import { tavilySearch } from "../lib/tavily";
import { adminReports } from "./reports";
import { shiftDay, startOfUtcDay, utcDay, utcMonth } from "../lib/time";

export const admin = new Hono<AppEnv>();


/** Admins only (emails in ADMIN_EMAILS). Everyone else gets a plain 404: the page does not exist for them. */
admin.use("*", async (c, next) => {
  const { session, config } = c.var;
  if (!session || !config.adminEmails.includes(session.user.email.toLowerCase())) return fail(c, 404, "Not found");
  await next();
});

type GroupRow = { key: string | null; calls: number; cost: number; tokens_in: number; tokens_out: number };

async function costs(db: D1Database, fromDay: string, column: "feature" | "model") {
  const { results } = await db
    .prepare(
      `SELECT ${column} AS key, COUNT(*) AS calls, SUM(cost_usd) AS cost, SUM(tokens_in) AS tokens_in, SUM(tokens_out) AS tokens_out
       FROM ledger WHERE day >= ?1 GROUP BY ${column} ORDER BY cost DESC, calls DESC`,
    )
    .bind(fromDay)
    .all<GroupRow>();
  return results.map<CostRow>((row) => ({
    key: row.key ?? "unknown",
    calls: row.calls,
    costUsd: row.cost ?? 0,
    tokensIn: row.tokens_in ?? 0,
    tokensOut: row.tokens_out ?? 0,
  }));
}

const total = (rows: CostRow[]) => rows.reduce((sum, row) => sum + row.costUsd, 0);

admin.get("/overview", async (c) => {
  const db = c.env.DB;
  const { limits } = c.var.config;
  const day = utcDay();
  const from30 = shiftDay(day, -29);
  const month = utcMonth();
  const now = Date.now();

  const [paused, budget, todayFeature, todayModel, monthFeature, monthModel] = await Promise.all([
    isPaused(db),
    readBudget(db, day),
    costs(db, day, "feature"),
    costs(db, day, "model"),
    costs(db, from30, "feature"),
    costs(db, from30, "model"),
  ]);
  const [tavily, cache, emails, users] = await Promise.all([
    db.prepare("SELECT used FROM tavily_months WHERE month = ?1").bind(month).first<{ used: number }>(),
    db.prepare("SELECT COUNT(*) AS n FROM tavily_cache WHERE expires_at > ?1").bind(now).first<{ n: number }>(),
    db.prepare("SELECT count FROM quota_usage WHERE subject = 'global' AND kind = 'emails' AND day = ?1").bind(day).first<{ count: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS total,
           SUM(CASE WHEN last_seen_at >= ?1 THEN 1 ELSE 0 END) AS today,
           SUM(CASE WHEN last_seen_at >= ?2 THEN 1 ELSE 0 END) AS week
         FROM users`,
      )
      .bind(startOfUtcDay(now), now - 7 * 24 * 60 * 60 * 1000)
      .first<{ total: number; today: number | null; week: number | null }>(),
  ]);

  return c.json<AdminOverview>({
    paused: paused.paused,
    pausedAt: paused.since ? new Date(paused.since).toISOString() : null,
    mode: budgetMode(budget.spent_usd, budget.reserved_usd, limits.aiBudgetUsdPerDay, limits.aiCheaperModelAt),
    budget: { day, limitUsd: limits.aiBudgetUsdPerDay, spentUsd: budget.spent_usd, reservedUsd: budget.reserved_usd },
    today: { byFeature: todayFeature, byModel: todayModel, totalUsd: total(todayFeature) },
    last30Days: { byFeature: monthFeature, byModel: monthModel, totalUsd: total(monthFeature) },
    tavily: { month, used: tavily?.used ?? 0, limit: limits.tavilySearchesPerMonth, cacheEntries: cache?.n ?? 0 },
    emailsToday: { sent: emails?.count ?? 0, limit: limits.emailsPerDay },
    users: { total: users?.total ?? 0, activeToday: users?.today ?? 0, active7Days: users?.week ?? 0 },
  });
});

/** Pause stops every paid call at once, by any one admin. Unpause goes through guardians (/api/guardian). */
admin.post("/pause", async (c) => {
  const body = await readJson(c);
  if (typeof body?.paused !== "boolean") return fail(c, 400, "Send {\"paused\": true|false}.");
  if (!body.paused) return fail(c, 403, "Unpause needs two guardians: propose it on the Guardians page.");
  await c.env.DB.batch([
    setPausedStatement(c.env.DB, body.paused),
    auditStatement(c.env.DB, c.var.session!.user.id, body.paused ? "admin.pause" : "admin.unpause"),
  ]);
  return c.json({ ok: true, paused: body.paused });
});

/** A real call through the gateway (quota, budget, ledger), to check that it works and what it costs. */
admin.post("/test-ai", async (c) => {
  const body = await readJson(c);
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > 500) return fail(c, 400, "Write a prompt of up to 500 characters.");
  try {
    const call = await startAi(await gateOf(c), {
      feature: "admin.test",
      role: "default",
      messages: [{ role: "user", content: prompt }],
      maxTokens: 120,
      quota: "messages",
    });
    for await (const piece of call.text) void piece;
    const result = await call.settled;
    if (result.status === "error") return fail(c, 503, "The model stopped with an error.");
    return c.json<AdminTestAiResponse>({
      text: result.text,
      model: result.model,
      mode: result.mode,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      costUsd: result.costUsd,
    });
  } catch (error) {
    if (error instanceof GateError) return fail(c, error.status, error.message);
    throw error;
  }
});

/** A real Tavily search through the gateway (cache, monthly cap, ledger). */
admin.post("/test-search", async (c) => {
  const body = await readJson(c);
  const query = typeof body?.query === "string" ? body.query.trim() : "";
  if (!query || query.length > 300) return fail(c, 400, "Write a query of up to 300 characters.");
  try {
    const { cached, credits, response } = await tavilySearch(await gateOf(c), "admin.test", { query, maxResults: 3 });
    return c.json<AdminTestSearchResponse>({
      cached,
      credits,
      results: response.results.map((item) => ({ title: item.title, url: item.url })),
    });
  } catch (error) {
    if (error instanceof GateError) return fail(c, error.status, error.message);
    throw error;
  }
});

// Reports from "Report a problem", behind the same admin guard.
admin.route("/", adminReports);
