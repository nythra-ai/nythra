/**
 * Trade Lab's data sources, read through the Worker because none of them can be called from a browser
 * (no CORS, or a key that must stay secret). The Worker only checks the request and passes the
 * provider's reply through; the browser parses it (the free Workers plan allows 10 ms of CPU).
 * Pure: unit tested in api/test/trade-logic.test.ts.
 */

export type Interval = "5min" | "1day";

export const INTERVALS: Interval[] = ["5min", "1day"];

/** US stock symbols: AAPL, BRK.B, BF-B. */
export function cleanSymbol(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const symbol = value.trim().toUpperCase();
  return /^[A-Z][A-Z0-9]{0,5}(?:[.-][A-Z0-9]{1,2})?$/.test(symbol) ? symbol : null;
}

export function cleanInterval(value: unknown): Interval | null {
  return value === "5min" || value === "1day" ? value : null;
}

/** SEC Central Index Key, always 10 digits in EDGAR's URLs. */
export function cleanCik(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{1,10}$/.test(value.trim())) return null;
  return value.trim().padStart(10, "0");
}

/** House Clerk years with financial disclosure files (2008 onwards), up to this year. */
export function cleanYear(value: unknown, now = new Date()): number | null {
  const year = typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(year) && year >= 2008 && year <= now.getUTCFullYear() ? year : null;
}

/** A filing's document id in the House Clerk's index. */
export function cleanDocId(value: unknown): string | null {
  return typeof value === "string" && /^\d{4,12}$/.test(value.trim()) ? value.trim() : null;
}

export type Origins = { twelveData: string; secData: string; secWww: string; house: string };

/** The real providers, or one test server standing in for all of them (development only). */
export function originsFor(testOrigin: string | null): Origins {
  if (testOrigin) {
    const base = testOrigin.replace(/\/+$/, "");
    return { twelveData: `${base}/twelvedata`, secData: `${base}/sec-data`, secWww: `${base}/sec-www`, house: `${base}/house` };
  }
  return {
    twelveData: "https://api.twelvedata.com",
    secData: "https://data.sec.gov",
    secWww: "https://www.sec.gov",
    house: "https://disclosures-clerk.house.gov",
  };
}

/** Bars kept per request: 5,000 five-minute bars is about 64 trading days; 1,000 days is about four years. */
export function timeSeriesUrl(origins: Origins, symbol: string, interval: Interval, key: string): string {
  const params = new URLSearchParams({
    symbol,
    interval,
    outputsize: interval === "5min" ? "5000" : "1000",
    timezone: "America/New_York",
    order: "asc",
    country: "United States",
    apikey: key,
  });
  return `${origins.twelveData}/time_series?${params}`;
}

/** The cache key never contains the API key. */
export function timeSeriesCacheKey(symbol: string, interval: Interval): string {
  return `https://trade-cache.nythra.invalid/time_series/${interval}/${encodeURIComponent(symbol)}`;
}

export const secTickersUrl = (origins: Origins) => `${origins.secWww}/files/company_tickers.json`;
export const secFactsUrl = (origins: Origins, cik: string) => `${origins.secData}/api/xbrl/companyfacts/CIK${cik}.json`;
export const secFilingsUrl = (origins: Origins, cik: string) => `${origins.secData}/submissions/CIK${cik}.json`;
export const houseIndexUrl = (origins: Origins, year: number) => `${origins.house}/public_disc/financial-pdfs/${year}FD.zip`;
export const housePtrUrl = (origins: Origins, year: number, docId: string) => `${origins.house}/public_disc/ptr-pdfs/${year}/${docId}.pdf`;

export type ProviderError = { status: 404 | 429 | 502 | 503; error: string };

/**
 * Twelve Data answers errors with HTTP 200 and a small JSON body, so the start of the body says
 * whether it is a series. Only the error case is parsed (it is a few hundred bytes).
 */
export function twelveDataError(body: string, symbol: string): ProviderError | null {
  if (body.startsWith('{"meta"')) return null;
  let parsed: { code?: unknown; message?: unknown };
  try {
    parsed = JSON.parse(body) as { code?: unknown; message?: unknown };
  } catch {
    return { status: 502, error: "The market data provider sent a reply Nythra could not read. Try again later, or open a CSV." };
  }
  const code = typeof parsed.code === "number" ? parsed.code : 0;
  const message = typeof parsed.message === "string" ? parsed.message : "";
  if (code === 401 || code === 403 || /api key/i.test(message)) {
    return { status: 503, error: "Nythra's market data key was refused by the provider. Open a CSV, or add your own Twelve Data key." };
  }
  if (code === 429) {
    return { status: 429, error: "Nythra's shared market data has used its allowance for now. Try again in a minute, open a CSV, or add your own Twelve Data key." };
  }
  if (code === 400 || code === 404 || /symbol|not found/i.test(message)) {
    return { status: 404, error: `The market data provider has no US stock called ${symbol}. Check the symbol.` };
  }
  return { status: 502, error: "The market data provider could not answer right now. Try again later, or open a CSV." };
}
