import { describe, expect, it } from "vitest";
import { dailyBars, intradayBars, tradingViewCsv, twelveDataReply } from "../../e2e/support/market-data.mjs";
import type { Candle } from "../src/lib/trade/analysis";
import { ORB_DEFAULTS, RSI_DEFAULTS, averageRange, orbDay, orbHistory, orbLatest, rsi, rsiHistory, rsiLatest, sessionsOf, statsOf, verdictOf } from "../src/lib/trade/analysis";
import { parseStamp, readPriceCsv, symbolFromName } from "../src/lib/trade/csv";
import { parseHouseIndex, parsePtr, searchFilings } from "../src/lib/trade/house";
import { findCompany, quarterlyFigures, recentEightKs } from "../src/lib/trade/sec";
import { sizePosition } from "../src/lib/trade/sizing";
import { timeMachine } from "../src/lib/trade/timemachine";
import { seriesFromTwelveData } from "../src/lib/trade/twelvedata";
import type { Series } from "../src/lib/trade/types";

const intradaySeries = (sessions: number, seed = 7): Series => {
  const result = seriesFromTwelveData(twelveDataReply("NYTH", "5min", intradayBars({ sessions, seed })), "NYTH", "5min", "test");
  if (!result.ok) throw new Error(result.error);
  return result.series;
};

describe("reading price CSVs", () => {
  it("reads a TradingView export with unix times into New York 5-minute bars", () => {
    const csv = tradingViewCsv(intradayBars({ sessions: 3 }));
    const result = readPriceCsv(csv, "BATS_NYTH, 5.csv");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [series] = result.series;
    expect(series!.symbol).toBe("NYTH");
    expect(series!.interval).toBe("5min");
    expect(series!.bars).toHaveLength(3 * 78);
    expect(series!.bars[0]!.time).toBe("09:30");
    expect(series!.bars.at(-1)!.time).toBe("15:55");
    expect(series!.notes).toEqual([]);
  });

  it("reads a Nasdaq-style daily export with dollar signs and US dates, oldest first", () => {
    const csv = ["Date,Close/Last,Volume,Open,High,Low", "12/12/2026,$101.50,1000,$100.00,$102.00,$99.50", "12/11/2026,$100.00,900,$99.00,$100.50,$98.80"].join("\n");
    const result = readPriceCsv(csv, "HistoricalData_123.csv");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.series[0]!.interval).toBe("1day");
    expect(result.series[0]!.symbol).toBe("PRICES");
    expect(result.series[0]!.bars.map((bar) => bar.date)).toEqual(["2026-12-11", "2026-12-12"]);
    expect(result.series[0]!.bars[1]!.close).toBe(101.5);
  });

  it("combines 1-minute bars, drops extended hours and says so", () => {
    const rows = ["datetime,open,high,low,close,volume", "2026-12-14 08:00,10,10,10,10,1"];
    for (let minute = 0; minute < 10; minute++) rows.push(`2026-12-14 09:${30 + minute},${10 + minute},${10.5 + minute},${9.5 + minute},${10.2 + minute},10`);
    const result = readPriceCsv(rows.join("\n"), "ABC.csv");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const series = result.series[0]!;
    expect(series.bars).toHaveLength(2);
    expect(series.bars[0]).toMatchObject({ time: "09:30", open: 10, high: 14.5, low: 9.5, close: 14.2, volume: 50 });
    expect(series.notes.join(" ")).toMatch(/outside regular hours/);
    expect(series.notes.join(" ")).toMatch(/1-minute bars were combined/);
    expect(series.notes.join(" ")).toMatch(/New York exchange time/);
  });

  it("splits a file by its symbol column", () => {
    const csv = ["symbol,date,open,high,low,close", "AAA,2026-12-11,1,2,0.5,1.5", "BBB,2026-12-11,5,6,4,5.5", "AAA,2026-12-12,1.5,2,1,1.8"].join("\n");
    const result = readPriceCsv(csv, "mixed.csv");
    expect(result.ok && result.series.map((series) => `${series.symbol}:${series.bars.length}`)).toEqual(["AAA:2", "BBB:1"]);
  });

  it("refuses what it cannot use, plainly", () => {
    expect(readPriceCsv("date,close\n2026-12-11,1", "x.csv")).toMatchObject({ ok: false, error: expect.stringMatching(/open, high, low/) });
    const fifteen = ["datetime,open,high,low,close", "2026-12-14 09:30,1,1,1,1", "2026-12-14 09:45,1,1,1,1", "2026-12-14 10:00,1,1,1,1"].join("\n");
    expect(readPriceCsv(fifteen, "x.csv")).toMatchObject({ ok: false, error: expect.stringMatching(/15-minute/) });
  });

  it("parses the usual date formats", () => {
    expect(parseStamp("2026-12-14T14:30:00Z")).toEqual({ date: "2026-12-14", time: "09:30", zoned: true });
    expect(parseStamp("2026-07-14 09:30:00-04:00")).toEqual({ date: "2026-07-14", time: "09:30", zoned: true });
    expect(parseStamp("1765722600")).toEqual({ date: "2025-12-14", time: "09:30", zoned: true });
    expect(parseStamp("1765670400")).toEqual({ date: "2025-12-14", time: null, zoned: true });
    expect(parseStamp("12/14/2026 1:05 PM")).toEqual({ date: "2026-12-14", time: "13:05", zoned: false });
    expect(parseStamp("yesterday")).toBeNull();
    expect(symbolFromName("NASDAQ_AAPL, 5.csv")).toBe("AAPL");
    expect(symbolFromName("brk.b.csv")).toBe("BRK.B");
  });
});

describe("Twelve Data replies", () => {
  it("rejects stocks outside New York and passes the provider's message on", () => {
    const foreign = { ...twelveDataReply("X", "1day", dailyBars({ days: 3 })), meta: { symbol: "X", exchange: "LSE", exchange_timezone: "Europe/London" } };
    expect(seriesFromTwelveData(foreign, "X", "1day", "t")).toMatchObject({ ok: false, error: expect.stringMatching(/US stocks/) });
    expect(seriesFromTwelveData({ code: 404, message: "**symbol** not found" }, "X", "1day", "t")).toMatchObject({ ok: false, error: "The provider said: symbol not found" });
  });
});

const candle = (slot: number, open: number, high: number, low: number, close: number): Candle => ({ slot, open, high, low, close });

describe("opening-range breakout", () => {
  const range = [candle(0, 100, 101, 99, 100.5), candle(1, 100.5, 101.5, 100, 101), candle(2, 101, 101.2, 100.2, 101)];

  it("buys the close above the range, stop at the middle, and takes the target", () => {
    const day = orbDay([...range, candle(3, 101, 102, 100.9, 102), candle(4, 102, 104, 101.9, 103.8), candle(5, 103.8, 108, 103, 107)], ORB_DEFAULTS);
    expect(day.range).toEqual({ high: 101.5, low: 99 });
    expect(day.trade).toMatchObject({ entryAt: "09:45", entry: 102, stop: 100.25, outcome: "target", r: 2, exitAt: "09:55" });
    expect(day.trade!.target).toBeCloseTo(105.5);
  });

  it("checks the stop first when one bar touches both", () => {
    const day = orbDay([...range, candle(3, 101, 102, 100.9, 102), candle(4, 102, 110, 100, 103)], ORB_DEFAULTS);
    expect(day.trade).toMatchObject({ outcome: "stop", r: -1, exit: 100.25 });
  });

  it("sells at the close when neither is hit, and skips late breakouts", () => {
    const day = orbDay([...range, candle(3, 101, 102, 100.9, 102), candle(4, 102, 102.5, 101.5, 102.3)], { ...ORB_DEFAULTS, stop: "low" });
    expect(day.trade).toMatchObject({ outcome: "close", stop: 99 });
    expect(day.trade!.r).toBeCloseTo(0.1);
    const late = [...range, candle(30, 101, 101.4, 100.9, 101.3), candle(31, 101.3, 103, 101.2, 102.5), candle(32, 102.5, 103, 102, 102.6)];
    expect(orbDay(late, ORB_DEFAULTS).trade).toBeNull();
    expect(orbDay(late, { ...ORB_DEFAULTS, lastEntry: "15:00" }).trade).not.toBeNull();
    expect(orbDay(range.slice(0, 2), ORB_DEFAULTS)).toEqual({ range: null, trade: null });
  });

  it("replays every full session and plans the latest one", () => {
    const series = intradaySeries(30);
    const sessions = sessionsOf(series);
    expect(sessions).toHaveLength(30);
    const history = orbHistory(sessions, ORB_DEFAULTS);
    expect(history.sessions).toBe(30);
    expect(history.trades.length + history.noTrade).toBe(30);
    expect(history.trades.length).toBeGreaterThan(5);
    const latest = orbLatest(sessions, ORB_DEFAULTS)!;
    expect(latest.date).toBe(sessions.at(-1)!.date);
    expect(latest.plan!.stop).toBeLessThan(latest.plan!.entry);
    expect(latest.plan!.target - latest.plan!.entry).toBeCloseTo(2 * (latest.plan!.entry - latest.plan!.stop));
  });
});

describe("RSI bounce", () => {
  it("computes Wilder's RSI", () => {
    const rising = Array.from({ length: 20 }, (_, i) => 10 + i);
    expect(rsi(rising).slice(0, 14).every((value) => value === null)).toBe(true);
    expect(rsi(rising)[14]).toBe(100);
    const flat = Array.from({ length: 30 }, (_, i) => (i % 2 ? 11 : 10));
    const last = rsi(flat)[29]!;
    expect(last).toBeGreaterThan(45);
    expect(last).toBeLessThan(55);
  });

  it("finds bounces in daily bars, one trade at a time", () => {
    const result = seriesFromTwelveData(twelveDataReply("NYTH", "1day", dailyBars({ days: 320 })), "NYTH", "1day", "test");
    if (!result.ok) throw new Error(result.error);
    const history = rsiHistory(result.series, RSI_DEFAULTS);
    expect(history.trades.length).toBeGreaterThan(2);
    for (let i = 1; i < history.trades.length; i++) expect(history.trades[i]!.entryAt > history.trades[i - 1]!.exitAt).toBe(true);
    for (const trade of history.trades) {
      expect(trade.stop).toBeLessThan(trade.entry);
      if (trade.outcome === "stop") expect(trade.r).toBe(-1);
      if (trade.outcome === "target") expect(trade.r).toBeCloseTo(2);
    }
    const latest = rsiLatest(result.series, RSI_DEFAULTS)!;
    expect(latest.rsi).not.toBeNull();
  });
});

describe("numbers and verdicts", () => {
  it("measures the deepest drop of the running total", () => {
    expect(statsOf([{ r: 2 }, { r: -1 }, { r: -1 }, { r: 2 }, { r: -1 }])).toMatchObject({ trades: 5, wins: 2, losses: 3, totalR: 1, maxDrawdownR: 2, bestR: 2, worstR: -1 });
  });

  it("says too few, edge, loss or coin flip", () => {
    expect(verdictOf([1, 2], null).tone).toBe("few");
    expect(verdictOf(Array(20).fill(1), 0.5).tone).toBe("edge");
    expect(verdictOf(Array(20).fill(1), -0.2).tone).toBe("coin");
    expect(verdictOf(Array(20).fill(-1), null).tone).toBe("loss");
    expect(verdictOf([2, -1, -1, 2, -1, 2, -1, -1, 2, -1, -1, 2], null).tone).toBe("coin");
    const [low, high] = averageRange([1, -1, 1, -1]);
    expect(low).toBeLessThan(high);
  });
});

describe("Time Machine", () => {
  it("needs 20 full sessions", () => {
    expect(timeMachine(sessionsOf(intradaySeries(19)), ORB_DEFAULTS)).toEqual({ error: expect.stringMatching(/at least 20 full sessions of 5-minute bars; this data has 19/) });
  });

  it("repeats exactly with the same seed and changes with another", () => {
    const sessions = sessionsOf(intradaySeries(25));
    const first = timeMachine(sessions, ORB_DEFAULTS, { replays: 2000 });
    const again = timeMachine(sessions, ORB_DEFAULTS, { replays: 2000 });
    const other = timeMachine(sessions, ORB_DEFAULTS, { replays: 2000, seed: 20 });
    expect(again).toEqual(first);
    expect(other).not.toEqual(first);
    if ("error" in first) throw new Error(first.error);
    expect(first.outcomes.target + first.outcomes.stop + first.outcomes.close).toBe(first.tradeDays);
    expect(first.tradeDays).toBeGreaterThan(100);
    expect(first.lowR).toBeGreaterThanOrEqual(-1);
    expect(first.highR).toBeLessThanOrEqual(2);
    expect(first.runs20).not.toBeNull();
  });
});

describe("position size and risk check", () => {
  const base = { capital: 10_000, riskPercent: 1, dailyLossPercent: 2, lostToday: 0, entry: 50, stop: 49 };

  it("sizes by the risk per trade", () => {
    expect(sizePosition(base)).toMatchObject({ verdict: "PASS", shares: 100, riskDollars: 100, positionValue: 5000, limitedBy: "risk" });
  });

  it("caps by cash and by what is left of the daily limit", () => {
    expect(sizePosition({ ...base, stop: 49.9 })).toMatchObject({ verdict: "PASS", shares: 200, limitedBy: "cash" });
    expect(sizePosition({ ...base, lostToday: 150 })).toMatchObject({ verdict: "PASS", shares: 50, limitedBy: "daily" });
  });

  it("blocks with a reason", () => {
    expect(sizePosition({ ...base, stop: 51 }).reasons[0]).toMatch(/below the entry/);
    expect(sizePosition({ ...base, lostToday: 200 }).reasons[0]).toMatch(/already reached/);
    expect(sizePosition({ ...base, stop: 10, riskPercent: 0.1 })).toMatchObject({ verdict: "BLOCK", reasons: [expect.stringMatching(/more than your limit per trade/)] });
    expect(sizePosition({ ...base, capital: NaN }).verdict).toBe("BLOCK");
  });
});

describe("SEC EDGAR", () => {
  it("finds a company by ticker, class shares included", () => {
    const list = { "0": { cik_str: 320193, ticker: "AAPL", title: "Apple Inc." }, "1": { cik_str: 1067983, ticker: "BRK-B", title: "Berkshire Hathaway Inc" } };
    expect(findCompany(list, "aapl")).toEqual({ cik: "0000320193", name: "Apple Inc.", ticker: "AAPL" });
    expect(findCompany(list, "BRK.B")?.cik).toBe("0001067983");
    expect(findCompany(list, "ZZZZ")).toBeNull();
  });

  it("reads quarters and works out a missing Q4 from the year", () => {
    const fact = (start: string, end: string, val: number, filed = "2026-01-30") => ({ start, end, val, filed });
    const facts = {
      facts: {
        "us-gaap": {
          Revenues: {
            units: {
              USD: [fact("2025-01-01", "2025-03-31", 100), fact("2025-04-01", "2025-06-30", 110), fact("2025-07-01", "2025-09-30", 120), fact("2025-01-01", "2025-12-31", 460, "2026-02-20")],
            },
          },
          NetIncomeLoss: { units: { USD: [fact("2025-07-01", "2025-09-30", 12), fact("2025-07-01", "2025-09-30", 13, "2026-03-01")] } },
          EarningsPerShareDiluted: { units: { "USD/shares": [fact("2025-07-01", "2025-09-30", 0.5)] } },
        },
      },
    };
    const { rows } = quarterlyFigures(facts);
    expect(rows.map((row) => row.end)).toEqual(["2025-12-31", "2025-09-30", "2025-06-30", "2025-03-31"]);
    expect(rows[0]!.revenue).toEqual({ value: 130, derived: true });
    expect(rows[1]).toMatchObject({ revenue: { value: 120, derived: false }, netIncome: { value: 13, derived: false }, eps: { value: 0.5, derived: false } });
  });

  it("lists 8-K reports with what their items mean", () => {
    const submissions = {
      filings: { recent: { form: ["10-Q", "8-K"], accessionNumber: ["0000000001-26-000001", "0000320193-26-000024"], filingDate: ["2026-11-01", "2026-11-02"], items: ["", "2.02,9.01"], primaryDocument: ["q.htm", "k.htm"] } },
    };
    expect(recentEightKs(submissions, "0000320193")).toEqual([
      {
        date: "2026-11-02",
        items: [
          { code: "2.02", meaning: "Results of operations (earnings)" },
          { code: "9.01", meaning: "Financial statements and exhibits" },
        ],
        url: "https://www.sec.gov/Archives/edgar/data/320193/000032019326000024/k.htm",
      },
    ]);
  });
});

describe("House Periodic Transaction Reports", () => {
  const member = (last: string, type: string, date: string, id: string, state = "ZZ01") =>
    `<Member><Prefix>Hon.</Prefix><Last>${last}</Last><First>Jane</First><Suffix /><FilingType>${type}</FilingType><StateDst>${state}</StateDst><Year>2026</Year><FilingDate>${date}</FilingDate><DocID>${id}</DocID></Member>`;

  it("keeps only PTRs from the index, newest first, and searches them", () => {
    const xml = `<FinancialDisclosure>${member("Example", "P", "3/5/2026", "20030001")}${member("Sample", "C", "4/1/2026", "10000002")}${member("Sample", "P", "11/20/2026", "20030003", "YY02")}</FinancialDisclosure>`;
    const filings = parseHouseIndex(xml);
    expect(filings).toEqual([
      { name: "Hon. Jane Sample", state: "YY02", date: "2026-11-20", docId: "20030003", year: 2026 },
      { name: "Hon. Jane Example", state: "ZZ01", date: "2026-03-05", docId: "20030001", year: 2026 },
    ]);
    expect(searchFilings(filings, "example").map((filing) => filing.docId)).toEqual(["20030001"]);
    expect(searchFilings(filings, "yy02").map((filing) => filing.docId)).toEqual(["20030003"]);
  });

  it("reads transactions from a report's text cells", () => {
    const text = [
      " | Name: |   | Hon. Jane Example",
      " | ID |   | Owner |   | Asset |   | Transaction",
      " | SP |   | Example Widgets Inc. Common",
      "Stock (EXWD) [ST]",
      "P |   | 12/12/2025 |   | 01/06/2026 |   | $15,001 -",
      "$50,000",
      " | F      S     : New",
      " | Sample Robotics Corp. - Class A Common Stock (SRBT)",
      "[ST]",
      "S (partial) |   | 11/03/2026 |   | 11/20/2026 |   | $1,001 - $15,000",
      " | Treasury Bill (6-Week, Matures 12/3/2026) [GS]",
      "P |   | 10/20/2026 |   | 10/20/2026 |   | $15,001 -",
      "$50,000",
    ].join("\n");
    const parsed = parsePtr(text);
    expect(parsed.member).toBe("Hon. Jane Example");
    expect(parsed.transactions).toEqual([
      { owner: "Spouse", asset: "Example Widgets Inc. Common Stock (EXWD)", ticker: "EXWD", assetType: "ST", type: "Purchase", date: "2025-12-12", notified: "2026-01-06", amount: "$15,001 - $50,000" },
      { owner: null, asset: "Sample Robotics Corp. - Class A Common Stock (SRBT)", ticker: "SRBT", assetType: "ST", type: "Partial sale", date: "2026-11-03", notified: "2026-11-20", amount: "$1,001 - $15,000" },
      { owner: null, asset: "Treasury Bill (6-Week, Matures 12/3/2026)", ticker: null, assetType: "GS", type: "Purchase", date: "2026-10-20", notified: "2026-10-20", amount: "$15,001 - $50,000" },
    ]);
  });
});
