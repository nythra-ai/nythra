import { expect, test, type Browser, type Page } from "@playwright/test";
import type { TaskDetail } from "@nythra/shared";
import { BASE_URL, d1, hasProviderKey, sqlString, uniqueIp, useClientIp , visitor } from "./support/auth";

// Watchers against a site the tests control (e2e/support/test-site.mjs, port 8790), real Workflows,
// the real cron dispatcher, and the real model for summaries.
test.describe.configure({ retries: 1, timeout: 240_000 });

const SITE = "http://127.0.0.1:8790";

function resetDay() {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM quota_usage");
  d1("DELETE FROM budget_days");
  d1("DELETE FROM settings");
}
test.beforeEach(() => resetDay());
test.afterAll(() => resetDay());

const needsModel = () => test.skip(!hasProviderKey("OPENROUTER_API_KEY"), "OPENROUTER_API_KEY is not set");

async function setPage(name: string, html: string) {
  const response = await fetch(`${SITE}/pages/${name}`, { method: "PUT", body: html });
  expect(response.status).toBe(204);
}

const pricing = (trial: string, stamp: string) => `<!doctype html><html><head><title>Example pricing</title></head><body>
<nav>Home · Pricing · Blog</nav>
<main>
<h1>Pricing (example page for tests)</h1>
<p>Starter plan: 9 euros a month, up to 3 projects.</p>
<p>Team plan: 29 euros a month, unlimited projects and shared folders.</p>
<p>${trial}</p>
<p>${stamp}</p>
<p>Advertisement</p>
</main>
<footer>© 2026 Example Ltd</footer>
</body></html>`;

async function signedIn(browser: Browser, label: string) {
  void label;
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  const owner = await visitor(context, ip);
  const page = await context.newPage();
  await page.goto("/app/watchers");
  return { context, page, owner };
}

async function api<T = { task: TaskDetail }>(page: Page, method: string, path: string, body?: unknown) {
  return page.evaluate(
    async ({ method, path, body }) => {
      const response = await fetch(`/api${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
      });
      return { status: response.status, body: (await response.json().catch(() => ({}))) as unknown };
    },
    { method, path, body },
  ) as Promise<{ status: number; body: T & { error?: string } }>;
}

/** Plans and approves a page watcher through the API, and waits until it is on. */
async function createWatcher(page: Page, url: string, name: string) {
  const created = await api(page, "POST", "/tasks", { kind: "watcher", watcher: { kind: "page", urls: [url], schedule: "daily", name } });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  expect((await api(page, "POST", `/tasks/${created.body.task.id}/approve`)).status).toBe(200);
  await expect.poll(async () => (await api(page, "GET", `/tasks/${created.body.task.id}`)).body.task.status, { timeout: 60_000 }).toBe("done");
  return d1<{ id: string }>(`SELECT id FROM watchers WHERE task_id = ${sqlString(created.body.task.id)}`)[0]!.id;
}

const watcherRow = (id: string) =>
  d1<{ status: string; last_result: string | null; failures: number; email_updates: number; running_since: number | null }>(
    `SELECT status, last_result, failures, email_updates, running_since FROM watchers WHERE id = ${sqlString(id)}`,
  )[0];

/** Makes a watcher due and runs the real cron dispatcher, then waits for the check to finish. */
async function runCron(id: string) {
  // A marker in last_result shows when this check has finished (two failures in a row read the same).
  d1(`UPDATE watchers SET next_run_at = 0, last_run_at = NULL, last_result = 'test: waiting for the check' WHERE id = ${sqlString(id)}`);
  const before = "test: waiting for the check";
  const response = await fetch(`${BASE_URL}/cdn-cgi/local/scheduled?cron=${encodeURIComponent("*/15 * * * *")}`);
  expect(response.ok).toBe(true);
  await expect
    .poll(() => {
      const row = watcherRow(id)!;
      return row.running_since === null && row.last_result !== before ? row.last_result : null;
    }, { timeout: 90_000 })
    .not.toBeNull();
  return watcherRow(id)!;
}


test("a watcher reports a real change in the inbox, and ignores cosmetic ones", async ({ browser }) => {
  needsModel();
  const { context, page, owner } = await signedIn(browser, "watch-change");
  const name = `pricing-${Date.now()}`;
  await setPage(name, pricing("Free trial: 14 days.", "Updated: Dec 10, 2026 10:42 · 1,204 views"));

  // Created through the plan card.
  await page.getByLabel("Page address").fill(`${SITE}/pages/${name}`);
  await page.getByLabel("Name (optional)").fill("Example pricing");
  await page.getByRole("button", { name: "Plan the watcher" }).click();
  await expect(page.getByTestId("plan-card")).toBeVisible();
  await expect(page.getByTestId("plan-step")).toHaveText([/Take a first snapshot of 127\.0\.0\.1/, /Start watching/]);
  await expect(page.getByTestId("plan-estimate")).toContainText("$0.0000");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByTestId("task-view")).toHaveAttribute("data-status", "done", { timeout: 60_000 });
  const id = d1<{ id: string }>(`SELECT id FROM watchers WHERE owner = ${sqlString(owner)}`)[0]!.id;

  // Only dates, times and counters change: no change is reported.
  await setPage(name, pricing("Free trial: 14 days.", "Updated: 11 December 2026 3:05 pm · 1,318 views"));
  await page.goto(`/app/watchers?id=${id}`);
  await page.getByRole("button", { name: "Check now" }).click();
  await expect.poll(() => watcherRow(id)?.last_result, { timeout: 60_000 }).toBe("No meaningful change");
  expect(d1(`SELECT id FROM watcher_events WHERE watcher_id = ${sqlString(id)}`)).toEqual([]);

  // The content changes: the cron dispatcher runs the check, the change is summarized and sent.
  await setPage(name, pricing("Free trial: 30 days, no card needed.", "Updated: 12 December 2026 9:00 · 1,400 views"));
  expect((await runCron(id)).last_result).toBe("Changed");
  await page.getByTestId("nav-inbox").click();
  const event = page.getByTestId("inbox-event").first();
  await expect(event).toContainText("Changed: Example pricing");
  await expect(event).toContainText(/30 days/);
  await event.getByText(/What changed on/).click();
  await expect(event.getByTestId("event-diff")).toContainText("− Free trial: 14 days.");
  await expect(event.getByTestId("event-diff")).toContainText("+ Free trial: 30 days, no card needed.");
  await expect(page.getByTestId("inbox-unread")).toHaveText("1 unread");

  // No email: there are no accounts, so changes live in this browser's inbox.
  expect(d1<{ emailed: number }>(`SELECT emailed FROM watcher_events WHERE watcher_id = ${sqlString(id)}`).map((row) => row.emailed)).toEqual([0]);
  await context.close();
});

test("create, pause, resume and delete; at most 3 active watchers; deleting this browser's data removes them", async ({ browser }) => {
  const { context, page, owner } = await signedIn(browser, "watch-manage");
  const ids: string[] = [];
  for (let index = 0; index < 3; index++) {
    const name = `manage-${Date.now()}-${index}`;
    await setPage(name, pricing(`Free trial: ${index + 7} days.`, ""));
    ids.push(await createWatcher(page, `${SITE}/pages/${name}`, `Watcher ${index + 1}`));
  }
  await page.goto("/app/watchers");
  await expect(page.getByTestId("watcher-card")).toHaveCount(3);
  await expect(page.getByTestId("watcher-count")).toHaveText("3 of 3 active watchers");
  await expect(page.getByRole("form", { name: "New watcher" })).toHaveCount(0);
  // A fourth is refused, through the API as well.
  const fourth = await api(page, "POST", "/tasks", { kind: "watcher", watcher: { kind: "page", urls: [`${SITE}/pages/x`], schedule: "weekly" } });
  expect(fourth.status).toBe(429);
  expect(fourth.body.error).toBe("You already have 3 active watchers. Pause or delete one first.");

  // Pause one: now a new one could be planned; resuming while 3 are active is refused.
  await page.getByTestId("watcher-card").first().click();
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByTestId("watcher-status")).toHaveText("Paused");
  const paused = new URL(page.url()).searchParams.get("id")!;
  const name = `manage-extra-${Date.now()}`;
  await setPage(name, pricing("Free trial: 1 day.", ""));
  await createWatcher(page, `${SITE}/pages/${name}`, "Watcher 4");
  await page.goto(`/app/watchers?id=${paused}`);
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "You already have 3 active watchers. Pause or delete one first." })).toBeVisible();
  expect(watcherRow(paused)!.status).toBe("paused");

  // Delete it, with its history.
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("group", { name: "Delete this watcher?" }).getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/app\/watchers$/);
  await expect(page.getByTestId("watcher-card")).toHaveCount(3);
  expect(d1(`SELECT target FROM watcher_snapshots WHERE watcher_id = ${sqlString(paused)}`)).toEqual([]);

  // Someone else cannot touch them.
  const other = await signedIn(browser, "watch-other");
  for (const [method, path] of [["GET", `/watchers/${ids[1]}`], ["POST", `/watchers/${ids[1]}/pause`], ["DELETE", `/watchers/${ids[1]}`], ["POST", `/watchers/${ids[1]}/check`]] as const) {
    expect((await api(other.page, method, path, {})).status, `${method} ${path}`).toBe(404);
  }
  await other.context.close();

  // "Delete everything from this browser" removes watchers, their snapshots and their events.
  const deleted = await context.request.post("/api/browser/delete", { headers: { Origin: BASE_URL }, data: { confirm: "DELETE" } });
  expect(deleted.status()).toBe(200);
  expect(d1(`SELECT id FROM watchers WHERE owner = ${sqlString(owner)}`)).toEqual([]);
  expect(d1(`SELECT id FROM watcher_events WHERE owner = ${sqlString(owner)}`)).toEqual([]);
  expect(d1(`SELECT target FROM watcher_snapshots WHERE ${ids.map((id) => `watcher_id = ${sqlString(id)}`).join(" OR ")}`)).toEqual([]);
  await context.close();
});

test("a page robots.txt forbids is never read, and no watcher is made for it", async ({ browser }) => {
  const { context, page, owner } = await signedIn(browser, "watch-robots");
  const path = `/private/secret-${Date.now()}`;
  const created = await api(page, "POST", "/tasks", { kind: "watcher", watcher: { kind: "page", urls: [`${SITE}${path}`], schedule: "daily" } });
  expect(created.status).toBe(201);
  await page.goto(`/app/tasks?id=${created.body.task.id}`);
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByTestId("task-view")).toHaveAttribute("data-status", "failed", { timeout: 60_000 });
  await expect(page.getByTestId("task-error")).toContainText("The site's robots.txt asks bots not to read this page.");
  await expect(page.getByTestId("task-step").first()).toHaveAttribute("data-status", "blocked");
  const hits = (await (await fetch(`${SITE}/__hits?path=${encodeURIComponent(path)}`)).json()) as { hits: number };
  expect(hits.hits).toBe(0);
  expect(d1(`SELECT id FROM watchers WHERE owner = ${sqlString(owner)}`)).toEqual([]);
  await context.close();
});

test("checks are put off honestly while paused, and a watcher that keeps failing pauses itself and says so", async ({ browser }) => {
  const { context, page } = await signedIn(browser, "watch-fail");
  const name = `failing-${Date.now()}`;
  await setPage(name, pricing("Free trial: 14 days.", ""));
  const id = await createWatcher(page, `${SITE}/pages/${name}`, "Soon broken");

  // Pause (admin): the check is put off with the reason, not skipped silently.
  d1("INSERT INTO settings (key, value, updated_at) VALUES ('paused', '1', 0)");
  expect((await runCron(id)).last_result).toBe("Put off: Nythra is paused by its operator. The check will run when it is back.");
  d1("DELETE FROM settings");

  // The page disappears: three failed checks in a row pause the watcher, with an inbox entry.
  await fetch(`${SITE}/pages/${name}`, { method: "PUT", body: "" });
  for (let attempt = 1; attempt <= 3; attempt++) {
    const row = await runCron(id);
    expect(row.failures).toBe(attempt);
    expect(row.last_result).toMatch(/^Failed: /);
  }
  expect(watcherRow(id)!.status).toBe("failing");
  await page.goto(`/app/watchers?id=${id}`);
  await expect(page.getByTestId("watcher-status")).toHaveText("Paused after failures");
  await expect(page.getByTestId("inbox-event").first()).toContainText("Paused after 3 failed checks: Soon broken");
  await context.close();
});

test("a news watcher notes today's articles, then reports only new ones", async ({ browser }) => {
  needsModel();
  test.skip(!hasProviderKey("TAVILY_API_KEY"), "TAVILY_API_KEY is not set");
  const { context, page } = await signedIn(browser, "watch-news");
  const created = await api(page, "POST", "/tasks", { kind: "watcher", watcher: { kind: "news", topic: "renewable energy", schedule: "daily" } });
  expect(created.status).toBe(201);
  expect((await api(page, "POST", `/tasks/${created.body.task.id}/approve`)).status).toBe(200);
  await expect.poll(async () => (await api(page, "GET", `/tasks/${created.body.task.id}`)).body.task.status, { timeout: 60_000 }).toBe("done");
  const id = d1<{ id: string }>(`SELECT id FROM watchers WHERE task_id = ${sqlString(created.body.task.id)}`)[0]!.id;
  const seen = JSON.parse(d1<{ content: string }>(`SELECT content FROM watcher_snapshots WHERE watcher_id = ${sqlString(id)}`)[0]!.content) as string[];
  expect(seen.length).toBeGreaterThan(0);

  // Same results (24-hour search cache): nothing new to report.
  expect((await runCron(id)).last_result).toBe("No meaningful change");
  // Forget two of the seen articles: the next check reports exactly those as new
  // (counted independently here; a search can list the same address twice).
  const remaining = seen.slice(2);
  const forgotten = new Set(seen.slice(0, 2).filter((url) => !remaining.includes(url)));
  expect(forgotten.size).toBeGreaterThan(0);
  d1(`UPDATE watcher_snapshots SET content = ${sqlString(JSON.stringify(remaining))} WHERE watcher_id = ${sqlString(id)}`);
  expect((await runCron(id)).last_result).toBe("Changed");
  await page.goto("/app/inbox");
  const event = page.getByTestId("inbox-event").first();
  await expect(event).toContainText(`${forgotten.size} new article${forgotten.size === 1 ? "" : "s"}`);
  const links = await event.getByTestId("event-articles").locator("a").evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute("href")));
  expect(new Set(links)).toEqual(forgotten);
  await context.close();
});

test("a Trend Briefing is planned from the form, writes its first briefing at once, and checks every line", async ({ browser }) => {
  needsModel();
  test.skip(!hasProviderKey("TAVILY_API_KEY"), "TAVILY_API_KEY is not set");
  const { context, page } = await signedIn(browser, "watch-briefing");
  await page.getByLabel("Trend Briefing (several news topics)").check();
  await page.getByLabel(/Topics \(2 to 5, one per line\)/).fill("renewable energy\nelectric vehicles");
  await expect(page.getByLabel("How often")).toHaveValue("weekly");
  await page.getByRole("button", { name: "Plan the watcher" }).click();
  await expect(page.getByTestId("plan-card")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("plan-step")).toHaveCount(3);
  await expect(page.getByTestId("plan-step").first()).toContainText("Search the news for “renewable energy”");
  const taskId = new URL(page.url()).searchParams.get("id")!;
  await page.getByRole("button", { name: "Approve" }).click();
  await expect.poll(async () => (await api(page, "GET", `/tasks/${taskId}`)).body.task.status, { timeout: 60_000 }).toBe("done");
  const watcher = d1<{ id: string; next_run_at: number; config: string }>(`SELECT id, next_run_at, config FROM watchers WHERE task_id = ${sqlString(taskId)}`)[0]!;
  expect(JSON.parse(watcher.config)).toEqual({ topics: ["renewable energy", "electric vehicles"] });
  // Due at once: the first briefing comes at the next scheduled round.
  expect(watcher.next_run_at).toBeLessThanOrEqual(Date.now());

  const first = await runCron(watcher.id);
  expect(first.last_result).toMatch(/^Briefing with \d+ new stor(y|ies)$/);
  await page.goto("/app/inbox");
  const event = page.getByTestId("inbox-event").first();
  await expect(event).toContainText(/Briefing: \d+ new stor(y|ies) on [12] topics?/);
  const items = event.getByTestId("briefing-item");
  expect(await items.count()).toBeGreaterThan(0);
  // Every line carries a verdict; at least one is matched to its article by code.
  await expect(event.locator('[data-testid="briefing-item"][data-verified="yes"]').first()).toBeVisible();
  await expect(event.getByText(/\d+ of \d+ lines? verified against the article text\./)).toBeVisible();
  const articles = await event.getByTestId("event-articles").locator("a").count();
  expect(articles).toBeGreaterThan(0);
  // Citations point at numbered articles of this briefing.
  const citation = await event.locator('[data-testid="briefing-item"] a').first().getAttribute("href");
  expect(citation).toMatch(/^#.+-a\d+$/);

  // Same searches again (24-hour cache): nothing new, no second briefing.
  expect((await runCron(watcher.id)).last_result).toBe("No new stories on these topics");
  expect(d1<{ n: number }>(`SELECT COUNT(*) AS n FROM watcher_events WHERE watcher_id = ${sqlString(watcher.id)}`)[0]!.n).toBe(1);
  await context.close();
});
