import { expect, test, type Browser, type BrowserContextOptions } from "@playwright/test";
import {
  ADMIN_EMAIL,
  BASE_URL,
  d1,
  hasProviderKey,
  signIn,
  operatorEmail,
} from "./support/auth";

// Same numbers as TEST_LIMITS in api/scripts/e2e-serve.mjs.
const BUDGET = 0.15;
const USER_MESSAGES = 4;

test.describe.configure({ mode: "serial" });

const today = () => new Date().toISOString().slice(0, 10);

/** The e2e database belongs to the tests: start every test from a clean day. */
function resetDay() {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM quota_usage");
  d1("DELETE FROM budget_days");
  d1("DELETE FROM settings");
}

const json = { Origin: BASE_URL };

/** The admin signs in once; every test reuses that session (sign-in codes are rate limited). */
let adminState: BrowserContextOptions["storageState"];
test.beforeAll(async ({ browser }) => {
  resetDay();
  const context = await browser.newContext();
  await signIn(context.request, ADMIN_EMAIL);
  adminState = await context.storageState();
  await context.close();
});
const adminContext = (browser: Browser) => browser.newContext({ storageState: adminState });

test.beforeEach(() => resetDay());
test.afterAll(() => resetDay());

test("admin is not there for anyone else", async ({ browser, page }) => {
  // Guest.
  expect((await page.request.get("/api/admin/overview")).status()).toBe(404);
  await page.goto("/app/admin");
  await expect(page.getByText("This page is not available.")).toBeVisible();
  await expect(page.getByTestId("nav-admin")).toHaveCount(0);

  // Signed in as an operator (a guardian), but not an admin.
  const user = await browser.newContext();
  await signIn(user.request, operatorEmail(5));
  expect((await user.request.get("/api/admin/overview")).status()).toBe(404);
  for (const path of ["/api/admin/pause", "/api/admin/test-ai", "/api/admin/test-search"]) {
    const response = await user.request.post(path, { headers: json, data: { paused: true, prompt: "x", query: "x" } });
    expect(response.status(), path).toBe(404);
  }
  expect(d1("SELECT value FROM settings WHERE key = 'paused'")).toEqual([]);
  const userPage = await user.newPage();
  await userPage.goto("/app/admin");
  await expect(userPage.getByText("This page is not available.")).toBeVisible();
  await user.close();
});

test("a real AI call is recorded in the ledger with its real cost", async ({ browser }) => {
  test.skip(!hasProviderKey("OPENROUTER_API_KEY"), "OPENROUTER_API_KEY is not set");
  const admin = await adminContext(browser);
  const page = await admin.newPage();
  await page.goto("/app");
  await expect(page.getByTestId("quota-messages")).toHaveText(`${USER_MESSAGES} of ${USER_MESSAGES}`);
  await page.getByTestId("nav-admin").click();
  await expect(page.getByTestId("admin-state")).toHaveText("Running");

  const before = d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger")[0]!.n;
  await page.getByLabel("Prompt").fill("Reply with the single word: ready");
  await page.getByRole("button", { name: "Run AI call" }).click();
  await expect(page.getByTestId("admin-ai-result")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("admin-ai-model")).toContainText("anthropic/claude-sonnet-5.5");

  const rows = d1<{
    feature: string;
    provider: string;
    model: string;
    mode: string;
    tokens_in: number;
    tokens_out: number;
    cost_usd: number;
    status: string;
    generation_id: string | null;
  }>("SELECT * FROM ledger ORDER BY created_at DESC LIMIT 1");
  expect(d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger")[0]!.n).toBe(before + 1);
  const row = rows[0]!;
  expect(row).toMatchObject({ feature: "admin.test", provider: "openrouter", mode: "normal", status: "ok" });
  expect(row.model).toContain("claude-sonnet-5.5");
  expect(row.tokens_in).toBeGreaterThan(0);
  expect(row.tokens_out).toBeGreaterThan(0);
  expect(row.generation_id).toBeTruthy();
  // The cost is OpenRouter's own figure: positive, and in line with Sonnet's price for these tokens.
  expect(row.cost_usd).toBeGreaterThan(0);
  const listPrice = (row.tokens_in * 2 + row.tokens_out * 10) / 1_000_000;
  expect(row.cost_usd).toBeLessThan(listPrice * 3 + 0.000001);
  // The page shows the same cost, and the day's budget moved by exactly that much.
  await expect(page.getByTestId("admin-ai-cost")).toContainText(`$${row.cost_usd.toFixed(6)}`);
  const budget = d1<{ spent_usd: number; reserved_usd: number }>(`SELECT * FROM budget_days WHERE day = '${today()}'`)[0]!;
  expect(budget.spent_usd).toBeCloseTo(row.cost_usd, 12);
  expect(budget.reserved_usd).toBeCloseTo(0, 12);

  // One message used, shown in the meter.
  await expect(page.getByTestId("quota-messages")).toHaveText(`${USER_MESSAGES - 1} of ${USER_MESSAGES}`);
  await admin.close();
});

test("the quota holds under parallel requests and says when it resets", async ({ browser }) => {
  test.skip(!hasProviderKey("OPENROUTER_API_KEY"), "OPENROUTER_API_KEY is not set");
  const admin = await adminContext(browser);

  const calls = await Promise.all(
    Array.from({ length: 8 }, () =>
      admin.request.post("/api/admin/test-ai", { headers: json, data: { prompt: "Reply with: ok" }, timeout: 60_000 }),
    ),
  );
  const statuses = calls.map((response) => response.status()).sort();
  expect(statuses.filter((status) => status === 200)).toHaveLength(USER_MESSAGES);
  expect(statuses.filter((status) => status === 429)).toHaveLength(8 - USER_MESSAGES);

  const refused = calls.find((response) => response.status() === 429)!;
  expect((await refused.json()).error).toMatch(
    new RegExp(`^You have used all ${USER_MESSAGES} messages for today\\. It resets at 00:00 UTC`),
  );
  const status = await (await admin.request.get("/api/status")).json();
  const [messages, ...others] = status.quotas as { kind: string; limit: number; remaining: number }[];
  expect(messages).toEqual({ kind: "messages", label: "Messages", used: USER_MESSAGES, limit: USER_MESSAGES, remaining: 0 });
  // Every other allowance (research, uploads, tasks…) has its own counter: used-up messages do not touch them.
  expect(others.length).toBeGreaterThan(0);
  for (const meter of others) expect(meter.remaining, meter.kind).toBe(meter.limit);

  const page = await admin.newPage();
  await page.goto("/app/admin");
  await page.getByRole("button", { name: "Run AI call" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "You have used all" })).toBeVisible();
  await expect(page.getByTestId("quota-messages")).toHaveText(`0 of ${USER_MESSAGES}`);
  await admin.close();
});

test("the budget moves to a cheaper model at 80% and a free one at 100%", async ({ browser }) => {
  test.skip(!hasProviderKey("OPENROUTER_API_KEY"), "OPENROUTER_API_KEY is not set");
  const admin = await adminContext(browser);
  const page = await admin.newPage();
  const ask = async () => {
    const response = await admin.request.post("/api/admin/test-ai", {
      headers: json,
      data: { prompt: "Reply with: ok" },
      timeout: 60_000,
    });
    expect(response.status()).toBe(200);
    return response.json();
  };

  d1(`INSERT INTO budget_days (day, spent_usd, reserved_usd) VALUES ('${today()}', ${BUDGET * 0.85}, 0)`);
  const cheaper = await ask();
  expect(cheaper.mode).toBe("cheaper");
  expect(cheaper.model).toContain("claude-haiku-5.5");
  await page.goto("/app");
  await expect(page.getByTestId("banner-cheaper")).toBeVisible();

  d1(`UPDATE budget_days SET spent_usd = ${BUDGET} WHERE day = '${today()}'`);
  const free = await ask();
  expect(free.mode).toBe("low-power");
  expect(free.model).toBe("nvidia/nemotron-3.5-super-vl:free");
  expect(free.costUsd).toBe(0);
  await page.reload();
  await expect(page.getByTestId("banner-low-power")).toBeVisible();
  await expect(page.getByTestId("banner-low-power")).toContainText("Low-power mode");

  const modes = d1<{ mode: string; cost_usd: number }>(
    "SELECT mode, cost_usd FROM ledger WHERE feature = 'admin.test' ORDER BY created_at DESC LIMIT 2",
  );
  expect(modes).toEqual([
    { mode: "low-power", cost_usd: 0 },
    { mode: "cheaper", cost_usd: expect.any(Number) },
  ]);
  await admin.close();
});

test("Pause stops paid calls at once and everyone sees it", async ({ browser }) => {
  const admin = await adminContext(browser);
  const page = await admin.newPage();
  await page.goto("/app/admin");
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByTestId("admin-state")).toContainText("Paused since");
  await expect(page.getByTestId("banner-paused")).toBeVisible();

  const ledgerBefore = d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger")[0]!.n;
  const ai = await admin.request.post("/api/admin/test-ai", { headers: json, data: { prompt: "Reply with: ok" } });
  expect(ai.status()).toBe(503);
  expect((await ai.json()).error).toMatch(/^Nythra is paused by its operator/);
  const search = await admin.request.post("/api/admin/test-search", { headers: json, data: { query: "paused check" } });
  expect(search.status()).toBe(503);
  expect(d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger")[0]!.n).toBe(ledgerBefore);
  // A refused call does not use quota.
  expect(d1("SELECT * FROM quota_usage WHERE kind = 'messages'")).toEqual([]);

  // A guest sees it too.
  const guest = await browser.newPage();
  await guest.goto("/app");
  await expect(guest.getByTestId("banner-paused")).toContainText("Nythra is paused by its operator.");
  await guest.close();

  // One admin cannot unpause alone (phase 12: two guardians must approve; tested in guardian.spec.ts).
  await expect(page.getByRole("button", { name: "Unpause" })).toHaveCount(0);
  await expect(page.getByTestId("propose-unpause")).toHaveAttribute("href", "/app/guardian");
  expect((await admin.request.post("/api/admin/pause", { headers: json, data: { paused: false } })).status()).toBe(403);
  expect(d1<{ action: string }>("SELECT action FROM audit_log WHERE action LIKE 'admin.%' ORDER BY created_at DESC LIMIT 1")[0]!.action).toBe("admin.pause");
  // Clean up for the next tests, as a guardian approval would.
  d1("DELETE FROM settings WHERE key = 'paused'");
  await page.reload();
  await expect(page.getByTestId("admin-state")).toHaveText("Running");
  await expect(page.getByTestId("banner-paused")).toHaveCount(0);
  await admin.close();
});

test("web search uses Tavily once, then the 24-hour cache", async ({ browser }) => {
  test.skip(!hasProviderKey("TAVILY_API_KEY"), "TAVILY_API_KEY is not set");
  d1("DELETE FROM tavily_cache");
  const admin = await adminContext(browser);
  const page = await admin.newPage();
  await page.goto("/app/admin");
  const usedBefore = d1<{ used: number }>("SELECT used FROM tavily_months")[0]?.used ?? 0;
  const ledgerBefore = d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger WHERE provider = 'tavily'")[0]!.n;

  await page.getByLabel("Search query").fill("Cloudflare D1 free plan limits");
  await page.getByRole("button", { name: "Run search" }).click();
  await expect(page.getByTestId("admin-search-result")).toContainText("Live search, 1 credit used.", { timeout: 30_000 });
  await expect(page.getByTestId("admin-search-result").locator("a").first()).toHaveAttribute("href", /^https?:\/\//);

  // Same question, different spacing and case: served from the cache, no credit, no ledger row.
  await page.getByLabel("Search query").fill("  cloudflare   d1 FREE plan limits ");
  await page.getByRole("button", { name: "Run search" }).click();
  await expect(page.getByTestId("admin-search-result")).toContainText("From the 24-hour cache");

  expect(d1<{ used: number }>("SELECT used FROM tavily_months")[0]!.used).toBe(usedBefore + 1);
  expect(d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger WHERE provider = 'tavily'")[0]!.n).toBe(ledgerBefore + 1);
  await expect(page.getByTestId("admin-tavily")).toContainText(`${usedBefore + 1} of 900 credits · 1 cached`);
  await admin.close();
});

test("a visitor sees their browser's allowance, without signing in", async ({ page }) => {
  await page.goto("/app");
  await expect(page.getByTestId("quota-messages")).toHaveText(`${USER_MESSAGES} of ${USER_MESSAGES}`);
  const status = await (await page.request.get("/api/status")).json();
  expect(status).toMatchObject({ paused: false, mode: "normal", signedIn: false });
});
