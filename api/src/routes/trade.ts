import { Hono } from "hono";
import type { Context } from "hono";
import type { AppEnv } from "../lib/app-env";
import { withDeadline } from "../lib/deadline";
import { requesterOf } from "../lib/gateway";
import { fail } from "../lib/http";
import { ownerKey } from "../lib/owner";
import { consumeQuota, quotaChecks, refundQuota, QUOTA_LABELS } from "../lib/quota";
import type { QuotaCheck } from "../lib/quota";
import { hitRateLimit } from "../lib/rate-limit";
import { nextUtcMidnight, utcDay } from "../lib/time";
import { politeSlot } from "../research/fetch-page";
import {
  cleanCik,
  cleanDocId,
  cleanInterval,
  cleanSymbol,
  cleanYear,
  houseIndexUrl,
  housePtrUrl,
  originsFor,
  secFactsUrl,
  secFilingsUrl,
  secTickersUrl,
  timeSeriesCacheKey,
  timeSeriesUrl,
  twelveDataError,
} from "../trade/sources";

/**
 * Trade Lab (analysis only, US stocks): price series from Nythra's Twelve Data key, and official
 * public records (SEC EDGAR, the House Clerk). The Worker checks each request and passes the reply
 * through; the browser parses and analyses it. Nothing here places orders or stores anything.
 */
export const trade = new Hono<AppEnv>();

const PROVIDER_DAY_KIND = "marketDataProvider";
const PROVIDER_SUBJECT = "provider:twelvedata";
const FETCH_MS = 15_000;

function agent(c: Context<AppEnv>) {
  const origin = c.var.config.primaryOrigin;
  return origin ? `NythraBot/1.0 (+${origin}/bot)` : "NythraBot/1.0 (Trade Lab; reads public records)";
}

function cache(): Cache | null {
  return typeof caches !== "undefined" ? (caches as unknown as { default: Cache }).default : null;
}

/** Price series (5-minute or daily bars) from Nythra's shared market data key. */
trade.get("/trade/bars", async (c) => {
  const symbol = cleanSymbol(c.req.query("symbol"));
  const interval = cleanInterval(c.req.query("interval"));
  if (!symbol) return fail(c, 400, "Give a US stock symbol, like AAPL.");
  if (!interval) return fail(c, 400, "Choose 5-minute or daily bars.");
  const { config } = c.var;
  if (!config.twelveDataKey) {
    return fail(c, 503, "Nythra's own market data is not available on this server. Open a CSV, or add your own Twelve Data key.");
  }

  const day = utcDay();
  const requester = await requesterOf(c);
  const checks = quotaChecks(requester, "marketData", config.limits);
  const taken = await consumeQuota(c.env.DB, "marketData", checks, day);
  if (!taken.ok) {
    const reset = new Date(nextUtcMidnight()).toISOString().slice(11, 16);
    const who = taken.index === 0 ? `You have used all ${taken.failed.limit}` : `This network has used all ${taken.failed.limit}`;
    return fail(c, 429, `${who} ${QUOTA_LABELS.marketData.toLowerCase()} from Nythra's data for today. It resets at 00:00 UTC (${reset} UTC). A CSV or your own key still works.`);
  }

  const cacheKey = new Request(timeSeriesCacheKey(symbol, interval));
  const store = cache();
  const hit = await store?.match(cacheKey);
  if (hit) return new Response(hit.body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Nythra-Cache": "hit" } });

  const giveBack = async (provider: QuotaCheck[]) => {
    await refundQuota(c.env.DB, "marketData", checks, day);
    if (provider.length) await refundQuota(c.env.DB, PROVIDER_DAY_KIND, provider, day);
  };

  const minute = await hitRateLimit(c.env.DB, "twelvedata", "global", config.limits.marketData.providerPerMinute, 60_000);
  if (!minute.allowed) {
    await giveBack([]);
    c.header("Retry-After", String(minute.retryAfterSeconds));
    return fail(c, 429, `Nythra's shared market data is busy. Try again in ${minute.retryAfterSeconds} seconds, open a CSV, or add your own Twelve Data key.`);
  }
  const provider: QuotaCheck[] = [{ subject: PROVIDER_SUBJECT, limit: config.limits.marketData.providerPerDay }];
  if (!(await consumeQuota(c.env.DB, PROVIDER_DAY_KIND, provider, day)).ok) {
    await giveBack([]);
    return fail(c, 429, "Nythra's shared market data has used today's allowance. It resets at 00:00 UTC. Open a CSV, or add your own Twelve Data key.");
  }

  let body: string;
  try {
    const url = timeSeriesUrl(originsFor(config.tradeTestOrigin), symbol, interval, config.twelveDataKey);
    body = await withDeadline(async (signal) => {
      const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
      if (!response.ok && response.status !== 400 && response.status !== 404 && response.status !== 429) throw new Error(`status ${response.status}`);
      return response.text();
    }, FETCH_MS);
  } catch {
    await giveBack(provider);
    return fail(c, 502, "The market data provider did not answer in time. Try again later, or open a CSV.");
  }
  const problem = twelveDataError(body, symbol);
  if (problem) {
    await giveBack(provider);
    return fail(c, problem.status, problem.error);
  }
  const seconds = interval === "5min" ? config.limits.marketData.cacheIntradaySeconds : config.limits.marketData.cacheDailySeconds;
  if (store) {
    c.executionCtx.waitUntil(store.put(cacheKey, new Response(body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${seconds}` } })));
  }
  return new Response(body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Nythra-Cache": "miss" } });
});

/**
 * Official public records, passed through as they are. Each browser may ask a limited number per
 * hour; replies are cached so the same file is fetched from the source once in a while, at most one
 * request a second per host.
 */
async function passThrough(c: Context<AppEnv>, url: string, type: string, cacheSeconds: number, notFound: string) {
  const limit = c.var.config.limits.officialData.perBrowserPerHour;
  const hour = await hitRateLimit(c.env.DB, "trade-official", ownerKey(c) ?? `ip:${c.var.ipKey}`, limit, 60 * 60 * 1000);
  if (!hour.allowed) return fail(c, 429, `This browser has asked for ${limit} public records in the last hour. Try again in ${Math.ceil(hour.retryAfterSeconds / 60)} minutes.`);

  const cacheKey = new Request(`https://trade-cache.nythra.invalid/official?u=${encodeURIComponent(url)}`);
  const store = cache();
  const hit = await store?.match(cacheKey);
  if (hit) return new Response(hit.body, { headers: { "Content-Type": type, "Cache-Control": "no-store", "X-Nythra-Cache": "hit" } });

  let response: Response;
  try {
    const host = new URL(url).host;
    await politeSlot(c.env.DB, host, Date.now);
    response = await withDeadline((signal) => fetch(url, { signal, headers: { "User-Agent": agent(c), Accept: "*/*" } }), FETCH_MS);
  } catch {
    return fail(c, 502, "The public source did not answer in time. Try again later.");
  }
  if (response.status === 404) return fail(c, 404, notFound);
  if (!response.ok || !response.body) return fail(c, 502, `The public source answered with an error (${response.status}). Try again later.`);
  if (store) {
    const [mine, kept] = response.body.tee();
    c.executionCtx.waitUntil(store.put(cacheKey, new Response(kept, { headers: { "Content-Type": type, "Cache-Control": `public, max-age=${cacheSeconds}` } })));
    return new Response(mine, { headers: { "Content-Type": type, "Cache-Control": "no-store", "X-Nythra-Cache": "miss" } });
  }
  return new Response(response.body, { headers: { "Content-Type": type, "Cache-Control": "no-store" } });
}

const origins = (c: Context<AppEnv>) => originsFor(c.var.config.tradeTestOrigin);

/** SEC's list of tickers and their CIK numbers (about 800 KB, the browser looks the symbol up). */
trade.get("/trade/sec/tickers", (c) => passThrough(c, secTickersUrl(origins(c)), "application/json; charset=utf-8", 24 * 60 * 60, "SEC's ticker list is not available."));

/** A company's reported figures (XBRL company facts). */
trade.get("/trade/sec/facts", (c) => {
  const cik = cleanCik(c.req.query("cik"));
  if (!cik) return fail(c, 400, "Give the company's SEC number (CIK).");
  return passThrough(c, secFactsUrl(origins(c), cik), "application/json; charset=utf-8", 6 * 60 * 60, "SEC has no reported figures for this company.");
});

/** A company's recent filings (for the 8-K list). */
trade.get("/trade/sec/filings", (c) => {
  const cik = cleanCik(c.req.query("cik"));
  if (!cik) return fail(c, 400, "Give the company's SEC number (CIK).");
  return passThrough(c, secFilingsUrl(origins(c), cik), "application/json; charset=utf-8", 60 * 60, "SEC has no filings for this company.");
});

/** The House Clerk's yearly index of financial disclosures (a small ZIP with an XML file). */
trade.get("/trade/house/index", (c) => {
  const year = cleanYear(c.req.query("year"));
  if (!year) return fail(c, 400, "Choose a year from 2008 on.");
  return passThrough(c, houseIndexUrl(origins(c), year), "application/zip", 6 * 60 * 60, `The House Clerk has no index for ${year} yet.`);
});

/** One Periodic Transaction Report (PDF), read in the browser. */
trade.get("/trade/house/ptr", (c) => {
  const year = cleanYear(c.req.query("year"));
  const id = cleanDocId(c.req.query("id"));
  if (!year || !id) return fail(c, 400, "Choose a report from the list.");
  return passThrough(c, housePtrUrl(origins(c), year, id), "application/pdf", 24 * 60 * 60, "The House Clerk has no such report.");
});
