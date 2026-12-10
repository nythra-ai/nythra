import type { Context } from "hono";
import type { AppEnv } from "./app-env";
import { sha256Hex } from "./crypto";
import { GateError, ledgerSubject, requesterOf } from "./gateway";
import { ledgerStatement } from "./ledger";
import { isPaused } from "./settings";
import { utcMonth } from "./time";

export type SearchOptions = {
  query: string;
  depth?: "basic" | "advanced";
  maxResults?: number;
  topic?: "general" | "news";
  timeRange?: "day" | "week" | "month" | "year";
  includeDomains?: string[];
  excludeDomains?: string[];
};

export type SearchResult = { title: string; url: string; content: string; score: number; publishedDate?: string };
export type SearchResponse = { query: string; results: SearchResult[]; answer?: string };

const CACHE_MS = 24 * 60 * 60 * 1000;

/** Same question, same cache entry: whitespace and case do not matter, domain order does not matter. */
export function normalizeSearch(options: SearchOptions) {
  const domains = (list?: string[]) =>
    [...new Set((list ?? []).map((domain) => domain.trim().toLowerCase()).filter(Boolean))].sort();
  return {
    query: options.query.trim().replace(/\s+/g, " ").toLowerCase(),
    depth: options.depth ?? "basic",
    maxResults: Math.min(Math.max(options.maxResults ?? 5, 1), 20),
    topic: options.topic ?? "general",
    timeRange: options.timeRange ?? null,
    includeDomains: domains(options.includeDomains),
    excludeDomains: domains(options.excludeDomains),
  };
}

export function creditsFor(depth: "basic" | "advanced") {
  return depth === "advanced" ? 2 : 1;
}

export async function cacheKey(options: SearchOptions) {
  return sha256Hex(JSON.stringify(normalizeSearch(options)));
}

/**
 * Tavily search through the gateway: 24-hour shared cache, monthly credit cap (atomic), Pause,
 * and a ledger row for every real call. A cache hit costs nothing and is not a call.
 */
export async function tavilySearch(
  c: Context<AppEnv>,
  feature: string,
  options: SearchOptions,
): Promise<{ cached: boolean; credits: number; response: SearchResponse }> {
  const { config } = c.var;
  const normal = normalizeSearch(options);
  if (!normal.query) throw new GateError(503, "unavailable", "The search query is empty.");
  const key = await sha256Hex(JSON.stringify(normal));
  const now = Date.now();

  const hit = await c.env.DB.prepare("SELECT response FROM tavily_cache WHERE key = ?1 AND expires_at > ?2")
    .bind(key, now)
    .first<{ response: string }>();
  if (hit) return { cached: true, credits: 0, response: JSON.parse(hit.response) as SearchResponse };

  if (!config.tavilyKey) throw new GateError(503, "unavailable", "Web search is not available right now.");
  if ((await isPaused(c.env.DB)).paused) {
    throw new GateError(503, "paused", "Nythra is paused by its operator, so paid work is stopped for now. Please try again later.");
  }

  const credits = creditsFor(normal.depth);
  const month = utcMonth(now);
  const limit = config.limits.tavilySearchesPerMonth;
  const [, reserved] = await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO tavily_months (month, used) VALUES (?1, 0) ON CONFLICT(month) DO NOTHING").bind(month),
    c.env.DB.prepare("UPDATE tavily_months SET used = used + ?2 WHERE month = ?1 AND used + ?2 <= ?3 RETURNING used").bind(
      month,
      credits,
      limit,
    ),
  ]);
  if ((reserved?.results.length ?? 0) === 0) {
    throw new GateError(503, "unavailable", "Web search has reached this month's limit. It comes back on the 1st (UTC).");
  }

  const refund = () =>
    c.env.DB.prepare("UPDATE tavily_months SET used = MAX(0, used - ?2) WHERE month = ?1").bind(month, credits).run();

  let response: Response;
  try {
    response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      signal: AbortSignal.timeout(20_000),
      headers: { Authorization: `Bearer ${config.tavilyKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        query: options.query.trim(),
        search_depth: normal.depth,
        max_results: normal.maxResults,
        topic: normal.topic,
        ...(normal.timeRange ? { time_range: normal.timeRange } : {}),
        ...(normal.includeDomains.length ? { include_domains: normal.includeDomains } : {}),
        ...(normal.excludeDomains.length ? { exclude_domains: normal.excludeDomains } : {}),
        include_usage: true,
      }),
    });
  } catch {
    await refund();
    throw new GateError(502, "provider", "Web search did not answer. Please try again.");
  }

  const who = ledgerSubject(await requesterOf(c));
  if (!response.ok) {
    await refund();
    await ledgerStatement(c.env.DB, { ...who, feature, provider: "tavily", units: 0, costUsd: 0, status: "error" }).run();
    throw new GateError(502, "provider", `Web search failed (${response.status}). Please try again.`);
  }

  const body = (await response.json()) as {
    query: string;
    answer?: string;
    results?: { title?: string; url?: string; content?: string; score?: number; published_date?: string }[];
    usage?: { credits?: number };
  };
  const result: SearchResponse = {
    query: body.query,
    answer: body.answer,
    results: (body.results ?? []).map((item) => ({
      title: item.title ?? "",
      url: item.url ?? "",
      content: item.content ?? "",
      score: item.score ?? 0,
      ...(item.published_date ? { publishedDate: item.published_date } : {}),
    })),
  };
  const used = typeof body.usage?.credits === "number" ? body.usage.credits : credits;

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO tavily_cache (key, response, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT(key) DO UPDATE SET response = excluded.response, created_at = excluded.created_at, expires_at = excluded.expires_at`,
    ).bind(key, JSON.stringify(result), now, now + CACHE_MS),
    // The free plan has no per-credit price; the credit count is what is limited.
    ledgerStatement(c.env.DB, { ...who, feature, provider: "tavily", model: normal.depth, units: used, costUsd: 0, status: "ok" }),
    c.env.DB.prepare("DELETE FROM tavily_cache WHERE expires_at < ?1").bind(now),
  ]);
  return { cached: false, credits: used, response: result };
}
