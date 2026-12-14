import { describe, expect, it } from "vitest";
import {
  cleanCik,
  cleanDocId,
  cleanInterval,
  cleanSymbol,
  cleanYear,
  housePtrUrl,
  originsFor,
  secFactsUrl,
  timeSeriesCacheKey,
  timeSeriesUrl,
  twelveDataError,
} from "../src/trade/sources";

describe("Trade Lab request checks", () => {
  it("accepts US stock symbols only", () => {
    expect(cleanSymbol(" aapl ")).toBe("AAPL");
    expect(cleanSymbol("BRK.B")).toBe("BRK.B");
    expect(cleanSymbol("BF-B")).toBe("BF-B");
    for (const bad of ["", "1ABC", "AAPL;DROP", "TOOLONGSYMBOL", "../etc", 42]) expect(cleanSymbol(bad)).toBeNull();
    expect(cleanInterval("5min")).toBe("5min");
    expect(cleanInterval("1min")).toBeNull();
  });

  it("checks CIK numbers, years and report ids", () => {
    expect(cleanCik("320193")).toBe("0000320193");
    expect(cleanCik("320193/../x")).toBeNull();
    const now = new Date("2026-12-15T00:00:00Z");
    expect(cleanYear("2026", now)).toBe(2026);
    expect(cleanYear("2027", now)).toBeNull();
    expect(cleanYear("2007", now)).toBeNull();
    expect(cleanDocId("20033751")).toBe("20033751");
    expect(cleanDocId("2003/../1")).toBeNull();
  });
});

describe("provider addresses", () => {
  it("asks Twelve Data for New York time, oldest first, US listings; the cache key has no API key", () => {
    const url = new URL(timeSeriesUrl(originsFor(null), "AAPL", "5min", "secret-key"));
    expect(url.origin).toBe("https://api.twelvedata.com");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ symbol: "AAPL", interval: "5min", outputsize: "5000", timezone: "America/New_York", order: "asc", country: "United States" });
    expect(timeSeriesCacheKey("AAPL", "5min")).not.toContain("secret");
  });

  it("points every provider at one test server in development", () => {
    const origins = originsFor("http://127.0.0.1:8790/");
    expect(secFactsUrl(origins, "0000320193")).toBe("http://127.0.0.1:8790/sec-data/api/xbrl/companyfacts/CIK0000320193.json");
    expect(housePtrUrl(origins, 2026, "20033751")).toBe("http://127.0.0.1:8790/house/public_disc/ptr-pdfs/2026/20033751.pdf");
    expect(secFactsUrl(originsFor(null), "0000320193")).toBe("https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json");
  });
});

describe("Twelve Data errors", () => {
  it("tells a series from an error by its first bytes", () => {
    expect(twelveDataError('{"meta":{"symbol":"AAPL"},"values":[]}', "AAPL")).toBeNull();
  });

  it("explains each error honestly", () => {
    expect(twelveDataError('{"code":404,"message":"**symbol** or **figi** parameter is missing or invalid.","status":"error"}', "ZZZQ")).toEqual({
      status: 404,
      error: "The market data provider has no US stock called ZZZQ. Check the symbol.",
    });
    expect(twelveDataError('{"code":429,"message":"You have run out of API credits"}', "AAPL")?.status).toBe(429);
    expect(twelveDataError('{"code":401,"message":"Invalid API key"}', "AAPL")?.status).toBe(503);
    expect(twelveDataError("<html>bad gateway</html>", "AAPL")?.status).toBe(502);
  });
});
