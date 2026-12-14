import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { d1, uniqueIp, useClientIp, visitor } from "./support/auth";
import { intradayBars, tradingViewCsv, twelveDataReply } from "./support/market-data.mjs";

// Trade Lab (the eighth workspace). Nythra's price data, SEC EDGAR and the House Clerk are all answered by the
// test site (TRADE_TEST_ORIGIN, made-up data); a visitor's own key is answered by the test in the browser.
test.describe.configure({ retries: 1, timeout: 120_000 });

function resetDay() {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM quota_usage");
  d1("DELETE FROM fetch_hosts");
}
test.beforeEach(() => resetDay());
test.afterAll(() => resetDay());

async function open(browser: Browser, route = "/app/trade") {
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  await visitor(context, ip);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /Content Security Policy|Refused to/.test(message.text())) errors.push(message.text());
  });
  await page.goto(route);
  if (route === "/app/trade") await expect(page.getByRole("heading", { level: 1, name: "Trade Lab" })).toBeVisible();
  return { context, page, errors };
}

const problem = (page: Page) => page.locator('p[role="alert"]');
const dataProblem = (page: Page) => page.locator('section[aria-label="Price data"] p[role="alert"]');

async function load(page: Page, symbol: string, bars: "5-minute (about 3 months)" | "Daily (about 4 years)" = "5-minute (about 3 months)") {
  await page.getByLabel("US stock symbol").fill(symbol);
  await page.getByLabel("Bars", { exact: true }).selectOption({ label: bars });
  await page.getByRole("button", { name: "Load prices" }).click();
}

test("Nythra's data: plan, replay, Time Machine and a sized trade, with no advice", async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  await expect(page.getByTestId("trade-notice")).toContainText("Not financial advice");

  await load(page, "nyth");
  const series = page.getByTestId("trade-series");
  await expect(series.getByRole("heading", { name: "NYTH · 5-minute bars" })).toBeVisible();
  await expect(series).toContainText("30 sessions (30 full)");
  await expect(series).toContainText("Source: Twelve Data, through Nythra");
  await expect(page.getByTestId("orb-latest")).toContainText(/Latest session in the data \(2026-11-11\): range \d/);
  const history = page.getByTestId("trade-history");
  await expect(history).toContainText("Trades");
  await expect(history.getByRole("table")).toBeVisible();
  await expect(page.getByTestId("trade-verdict")).toContainText("Verdict, from the replay of past sessions");

  await page.getByRole("button", { name: "Run Time Machine" }).click();
  const machine = page.getByTestId("time-machine");
  await expect(machine).toContainText("10,000");
  await expect(machine).toContainText("Built from 30 real sessions");
  await expect(page.getByTestId("trade-verdict")).toContainText("Verdict, from the replay of past sessions and Time Machine");
  const firstRun = (await machine.textContent()) ?? "";
  await page.getByRole("button", { name: "Run Time Machine" }).click();
  await expect(machine).toHaveText(firstRun);

  // A different range length is a different rule: the old Time Machine result goes away.
  await page.getByLabel("Opening range").selectOption({ label: "30 minutes" });
  await expect(machine).toBeHidden();

  await page.getByRole("button", { name: "Size this trade" }).click();
  const sizing = page.getByTestId("trade-sizing");
  await expect(sizing).toContainText("From: NYTH opening-range breakout");
  await expect(page.getByLabel("Entry price")).not.toHaveValue("");
  await expect(page.getByTestId("sizing-result")).toContainText(/PASS|BLOCK/);

  // The same series again comes from the cache, not from the provider (and still counts as a load).
  const again = await page.request.get("/api/trade/bars?symbol=NYTH&interval=5min");
  expect(again.status()).toBe(200);
  expect(again.headers()["x-nythra-cache"]).toBe("hit");
  expect(errors).toEqual([]);
  await context.close();
});

test("daily bars get the RSI bounce; unknown symbols and short data are explained", async ({ browser }) => {
  const { context, page } = await open(browser);
  await load(page, "NYTH", "Daily (about 4 years)");
  await expect(page.getByTestId("trade-series").getByRole("heading", { name: "NYTH · daily bars" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "RSI bounce" })).toBeVisible();
  await expect(page.getByTestId("rsi-latest")).toContainText(/RSI \d+\.\d/);
  await expect(page.getByTestId("trade-history")).toContainText("Trades");
  await expect(page.getByText("Time Machine needs 5-minute bars")).toBeVisible();

  await load(page, "ZZZQ");
  await expect(dataProblem(page)).toHaveText("The market data provider has no US stock called ZZZQ. Check the symbol.");

  await load(page, "FEWD");
  await page.getByRole("button", { name: "Run Time Machine" }).click();
  await expect(problem(page)).toContainText("needs at least 20 full sessions of 5-minute bars; this data has 8");

  await load(page, "AAPL;X");
  await expect(dataProblem(page)).toHaveText("Give a US stock symbol, like AAPL.");
  await context.close();
});

test("Nythra's data has a daily limit per browser; a CSV still works after it", async ({ browser }) => {
  const { context, page } = await open(browser);
  for (let i = 0; i < 20; i++) expect((await page.request.get("/api/trade/bars?symbol=NYTH&interval=1day")).status()).toBe(200);
  const refused = await page.request.get("/api/trade/bars?symbol=NYTH&interval=1day");
  expect(refused.status()).toBe(429);
  expect((await refused.json()).error).toMatch(/You have used all 20 price loads from Nythra's data for today\. .*A CSV or your own key still works\./);

  // A CSV export (TradingView style), read in the browser.
  await page.getByRole("radio", { name: "Your CSV file" }).click();
  const dir = mkdtempSync(path.join(tmpdir(), "trade-"));
  const file = path.join(dir, "BATS_NYTH, 5.csv");
  writeFileSync(file, tradingViewCsv(intradayBars({ sessions: 22, seed: 5 })));
  await page.getByTestId("trade-csv").setInputFiles(file);
  const series = page.getByTestId("trade-series");
  await expect(series).toContainText("22 sessions (22 full)");
  await expect(series).toContainText("Source: CSV file BATS_NYTH, 5.csv");

  const bad = path.join(dir, "notes.csv");
  writeFileSync(bad, "date,comment\n2026-12-01,hello\n");
  await page.getByTestId("trade-csv").setInputFiles(bad);
  await expect(dataProblem(page)).toContainText("notes.csv: Trade Lab could not find these columns: open, high, low, close.");
  await context.close();
});

test("your own key: the browser asks Twelve Data directly and Nythra's server never sees it", async ({ browser }) => {
  const { context, page } = await open(browser);
  const seen: string[] = [];
  await page.route("https://api.twelvedata.com/**", async (route) => {
    const url = new URL(route.request().url());
    seen.push(url.searchParams.get("apikey") ?? "");
    await route.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(twelveDataReply("NYTH", "5min", intradayBars({ sessions: 21, seed: 9 }))) });
  });
  const toNythra: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/trade/") || request.postData()?.includes("visitor-own-key")) toNythra.push(request.url());
  });

  await page.getByRole("radio", { name: "Your own data key" }).click();
  await page.getByLabel("Your Twelve Data API key").fill("visitor-own-key");
  await page.getByRole("button", { name: "Keep the key in this browser" }).click();
  await load(page, "NYTH");
  await expect(page.getByTestId("trade-series")).toContainText("Source: Twelve Data, with your own key");
  expect(seen).toEqual(["visitor-own-key"]);
  expect(toNythra).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("nythra.trade-key"))).toBe("visitor-own-key");

  await page.getByRole("button", { name: "Forget the key" }).click();
  await expect(page.getByLabel("Your Twelve Data API key")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("nythra.trade-key"))).toBeNull();
  await context.close();
});

test("position size: PASS within the limits, BLOCK with the reason", async ({ browser }) => {
  const { context, page } = await open(browser);
  await page.getByLabel("Entry price").fill("50");
  await page.getByLabel("Stop price").fill("49");
  const result = page.getByTestId("sizing-result");
  await expect(result).toContainText("PASS");
  await expect(result).toContainText("Shares100");
  await expect(result).toContainText("This is a size, not an order: Nythra never places trades.");
  await page.getByLabel("Lost today ($)").fill("200");
  await expect(result).toContainText("BLOCK");
  await expect(result).toContainText("Today's loss limit ($200.00) is already reached.");
  await page.getByLabel("Lost today ($)").fill("0");
  await page.getByLabel("Stop price").fill("51");
  await expect(result).toContainText("The stop must be below the entry");
  await context.close();
});

test("SEC filings: quarters with a worked-out Q4, and 8-K reports explained", async ({ browser }) => {
  const { context, page } = await open(browser);
  await page.getByLabel("Ticker").fill("nyth");
  await page.getByRole("button", { name: "Load filings" }).click();
  const result = page.getByTestId("sec-result");
  await expect(result.getByRole("link", { name: "Nythra Test Holdings Inc." })).toBeVisible();
  await expect(result).toContainText("CIK 0001234567");
  const rows = result.getByRole("table").locator("tbody tr");
  await expect(rows.first()).toContainText("2026-09-30");
  await expect(rows.first()).toContainText("$1.41B");
  await expect(rows.first()).toContainText("$210.0M");
  await expect(rows.first()).toContainText("$0.84");
  await expect(result.getByRole("row", { name: /2025-12-31/ })).toContainText("$1.30B*");
  await expect(result.getByRole("row", { name: /2026-06-30/ })).toContainText("−$35.0M");
  await expect(result).toContainText("Worked out as the full year minus the other three quarters");
  await expect(result).toContainText("2026-11-03: Results of operations (earnings)");
  await expect(result).toContainText("2026-08-01: Directors or officers changed");

  await page.getByLabel("Ticker").fill("QQQQZ");
  await page.getByRole("button", { name: "Load filings" }).click();
  await expect(problem(page)).toContainText("SEC has no company with the ticker QQQQZ");
  await context.close();
});

test("House trade reports: find by name, read a report, mark the loaded stock, and say when a scan can't be read", async ({ browser }) => {
  const { context, page } = await open(browser);
  await load(page, "NYTH", "Daily (about 4 years)");
  await expect(page.getByTestId("trade-series")).toBeVisible();

  await page.getByLabel("Member name or state (optional)").fill("example");
  await page.getByRole("button", { name: "Find reports" }).click();
  const list = page.getByTestId("house-list");
  await expect(list).toContainText("1 report.");
  await expect(list).toContainText("Hon. Jane Example ZZ01 · filed");
  await list.getByRole("button", { name: "Read" }).click();
  const report = page.getByTestId("house-report");
  await expect(report.getByRole("link", { name: "Original PDF" })).toHaveAttribute("href", /disclosures-clerk\.house\.gov\/public_disc\/ptr-pdfs\/\d{4}\/30000001\.pdf$/);
  const marked = report.locator("tbody tr").filter({ hasText: "NYTH" });
  await expect(marked).toContainText("2026-11-03");
  await expect(marked).toContainText("Purchase");
  await expect(marked).toContainText("$1,001 - $15,000");
  await expect(marked).toContainText("Spouse");
  await expect(marked).toHaveClass(/mark/);
  await expect(report.locator("tbody tr").filter({ hasText: "SRBT" })).toContainText("Partial sale");

  await page.getByLabel("Member name or state (optional)").fill("");
  await page.getByRole("button", { name: "Find reports" }).click();
  await expect(list).toContainText("2 reports.");
  await list.locator("li").filter({ hasText: "Sample" }).getByRole("button", { name: "Read" }).click();
  await expect(problem(page)).toContainText("This report is a scan of a paper form");
  await context.close();
});

test("links hand a question to Research Desk and a topic to Watchers; the feature page runs the tool", async ({ browser }) => {
  const { context, page } = await open(browser);
  await load(page, "NYTH", "Daily (about 4 years)");
  await page.getByTestId("trade-research").click();
  await expect(page).toHaveURL(/\/app\/research\?q=/);
  await expect(page.getByRole("textbox").first()).toHaveValue("What is the latest news and outlook for NYTH stock, from reliable sources?");

  await page.goto("/app/trade");
  await load(page, "NYTH", "Daily (about 4 years)");
  await page.getByTestId("trade-watch").click();
  await expect(page).toHaveURL(/\/app\/watchers\?kind=news&topic=NYTH/);
  await expect(page.getByRole("radio", { name: "News on a topic" })).toBeChecked();
  await expect(page.getByRole("textbox", { name: "Topic" })).toHaveValue("NYTH stock");

  await page.goto("/features/trade-lab");
  await expect(page.getByTestId("trade-notice")).toBeVisible();
  await load(page, "NYTH", "Daily (about 4 years)");
  await expect(page.getByTestId("trade-series")).toBeVisible();
  await context.close();
});
