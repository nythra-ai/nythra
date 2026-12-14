import { apiGet } from "../api";
import { shapeBars } from "./csv";
import type { Bar, Interval, Series } from "./types";

/**
 * Price series from Twelve Data: through Nythra's server (Nythra's key, never sent to the browser) or
 * straight from the browser with the visitor's own key (kept only in this browser).
 */

type TwelveDataSeries = {
  meta?: { symbol?: string; exchange?: string; exchange_timezone?: string };
  values?: { datetime?: string; open?: string; high?: string; low?: string; close?: string; volume?: string }[];
  code?: number;
  message?: string;
};

export const OWN_KEY_STORAGE = "nythra.trade-key";
const TWELVE_DATA = "https://api.twelvedata.com";

/** Turns Twelve Data's reply into a series. Pure. */
export function seriesFromTwelveData(data: TwelveDataSeries, symbol: string, interval: Interval, source: string): { ok: true; series: Series } | { ok: false; error: string } {
  if (!Array.isArray(data.values)) {
    return { ok: false, error: data.message ? `The provider said: ${data.message.replace(/\*\*/g, "").slice(0, 200)}` : "The provider sent no prices." };
  }
  if (data.meta?.exchange_timezone && data.meta.exchange_timezone !== "America/New_York") {
    return { ok: false, error: `${symbol} trades on ${data.meta.exchange ?? "an exchange"} outside New York. Trade Lab covers US stocks.` };
  }
  const bars: Bar[] = [];
  for (const value of data.values) {
    const [date, clock] = (value.datetime ?? "").split(" ");
    const bar = { open: Number(value.open), high: Number(value.high), low: Number(value.low), close: Number(value.close) };
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || ![bar.open, bar.high, bar.low, bar.close].every((n) => Number.isFinite(n) && n > 0)) continue;
    const volume = Number(value.volume);
    bars.push({ date, time: interval === "5min" && clock ? clock.slice(0, 5) : null, ...bar, volume: Number.isFinite(volume) ? volume : null });
  }
  if (!bars.length) return { ok: false, error: "The provider sent no usable prices." };
  const shaped = shapeBars(bars);
  if (!shaped.ok) return { ok: false, error: shaped.error };
  if (shaped.interval !== interval) return { ok: false, error: "The provider sent bars of another size than asked for." };
  const name = data.meta?.symbol ?? symbol;
  return { ok: true, series: { symbol: name, interval, bars: shaped.bars, source, notes: shaped.notes } };
}

export type Loaded = { ok: true; series: Series } | { ok: false; error: string };

/** Nythra's shared data (counts against today's price loads). */
export async function loadFromNythra(symbol: string, interval: Interval): Promise<Loaded> {
  const result = await apiGet<TwelveDataSeries>(`/trade/bars?${new URLSearchParams({ symbol, interval })}`);
  if (!result.ok) return { ok: false, error: result.error };
  return seriesFromTwelveData(result.data, symbol, interval, "Twelve Data, through Nythra");
}

/** The visitor's own key: this browser asks Twelve Data directly; Nythra's server never sees the key. */
export async function loadWithOwnKey(symbol: string, interval: Interval, key: string): Promise<Loaded> {
  const params = new URLSearchParams({
    symbol,
    interval,
    outputsize: interval === "5min" ? "5000" : "1000",
    timezone: "America/New_York",
    order: "asc",
    country: "United States",
    apikey: key,
  });
  let response: Response;
  try {
    response = await fetch(`${TWELVE_DATA}/time_series?${params}`, { credentials: "omit", referrerPolicy: "no-referrer" });
  } catch {
    return { ok: false, error: "Twelve Data could not be reached from this browser." };
  }
  const data = (await response.json().catch(() => null)) as TwelveDataSeries | null;
  if (!data) return { ok: false, error: `Twelve Data answered with an error (${response.status}).` };
  if (data.code === 401 || data.code === 403) return { ok: false, error: "Twelve Data did not accept this key. Check it on your Twelve Data dashboard." };
  if (data.code === 429) return { ok: false, error: "Your Twelve Data key has used its allowance for now (the free plan allows 8 requests a minute and 800 a day)." };
  return seriesFromTwelveData(data, symbol, interval, "Twelve Data, with your own key");
}
