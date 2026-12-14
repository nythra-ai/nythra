import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import type { TaskDetail } from "@nythra/shared";
import { BASE_URL, d1, sqlString, uniqueIp, useClientIp, visitor } from "./support/auth";

// Drift Watch (a site's health) and Security Watch (dependencies): watchers checked without AI,
// against the test site (:8790) and real OSV.dev, through the real cron dispatcher and Workflows.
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

async function setPage(name: string, html: string) {
  const response = await fetch(`${SITE}/pages/${name}`, { method: "PUT", body: html });
  expect(response.status).toBe(204);
}

const healthy = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Example shop — handmade cups and bowls</title>
<meta name="description" content="Handmade cups and bowls from a small studio, fired in small batches and shipped across Europe within a week.">
</head><body><main><h1>Handmade cups and bowls</h1><p>Every piece is thrown by hand and fired in small batches in our studio.</p></main></body></html>`;
const broken = healthy.replace(/<title>[^<]*<\/title>/, "");

async function open(browser: Browser) {
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  const owner = await visitor(context, ip);
  const page = await context.newPage();
  return { context, page, owner };
}

async function api<T = { task: TaskDetail }>(page: Page, method: string, route: string, body?: unknown) {
  return page.evaluate(
    async ({ method, route, body }) => {
      const response = await fetch(`/api${route}`, { method, headers: { "Content-Type": "application/json" }, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) });
      return { status: response.status, body: (await response.json().catch(() => ({}))) as unknown };
    },
    { method, route, body },
  ) as Promise<{ status: number; body: T & { error?: string } }>;
}

/** Plans from the form, approves, and waits until the watcher is on. */
async function planApproveAndWait(page: Page) {
  await page.getByRole("button", { name: "Plan the watcher" }).click();
  await expect(page).toHaveURL(/\/app\/tasks\?id=/, { timeout: 30_000 });
  const taskId = new URL(page.url()).searchParams.get("id")!;
  expect((await api(page, "POST", `/tasks/${taskId}/approve`)).status).toBe(200);
  await expect.poll(async () => (await api(page, "GET", `/tasks/${taskId}`)).body.task.status, { timeout: 90_000 }).toBe("done");
  return d1<{ id: string }>(`SELECT id FROM watchers WHERE task_id = ${sqlString(taskId)}`)[0]!.id;
}

async function runCron(id: string) {
  d1(`UPDATE watchers SET next_run_at = 0, last_run_at = NULL, last_result = 'test: waiting for the check' WHERE id = ${sqlString(id)}`);
  const response = await fetch(`${BASE_URL}/cdn-cgi/local/scheduled?cron=${encodeURIComponent("*/15 * * * *")}`);
  expect(response.ok).toBe(true);
  await expect
    .poll(() => {
      const row = d1<{ running_since: number | null; last_result: string | null }>(`SELECT running_since, last_result FROM watchers WHERE id = ${sqlString(id)}`)[0]!;
      return row.running_since === null && row.last_result !== "test: waiting for the check" ? row.last_result : null;
    }, { timeout: 120_000 })
    .not.toBeNull();
  return d1<{ last_result: string }>(`SELECT last_result FROM watchers WHERE id = ${sqlString(id)}`)[0]!.last_result;
}

test("Drift Watch reports a site that breaks, without AI, even when the AI budget is spent", async ({ browser }) => {
  const { context, page } = await open(browser);
  const name = `drift-${Date.now()}`;
  await setPage(name, healthy);
  const url = `${SITE}/pages/${name}`;

  // From a Visibility report's "Watch this site" link: the form is filled in.
  await page.goto(`/app/watchers?kind=site-health&site=${encodeURIComponent(url)}`);
  await expect(page.getByRole("radio", { name: "A site's health (SEO and security)" })).toBeChecked();
  await expect(page.getByLabel("Page to keep an eye on")).toHaveValue(url);
  await expect(page.getByLabel("How often")).toHaveValue("weekly");
  const id = await planApproveAndWait(page);

  // Nothing changed: no event.
  expect(await runCron(id)).toBe("No meaningful change");

  // The title disappears, and the AI budget is used up: the check still runs.
  await setPage(name, broken);
  const today = new Date().toISOString().slice(0, 10);
  d1(`INSERT INTO budget_days (day, spent_usd, reserved_usd) VALUES ('${today}', 1000, 0) ON CONFLICT(day) DO UPDATE SET spent_usd = 1000`);
  expect(await runCron(id)).toBe("Changed");
  const event = d1<{ title: string; summary: string; model: string | null; cost_usd: number }>(`SELECT title, summary, model, cost_usd FROM watcher_events WHERE watcher_id = ${sqlString(id)} ORDER BY created_at DESC LIMIT 1`)[0]!;
  expect(event.title).toContain("New problems");
  expect(event.summary).toContain("SEO: The page has no title (high)");
  expect(event.summary).toMatch(/Visibility grade went from [A-F] to [A-F]\./);
  expect(event.model).toBeNull();
  expect(event.cost_usd).toBe(0);

  await page.goto("/app/inbox");
  await expect(page.getByText("SEO: The page has no title (high)").first()).toBeVisible();
  await context.close();
});

test("Security Watch starts from a Dependency Check and reports only new advisories", async ({ browser }) => {
  const { context, page } = await open(browser);
  await page.goto("/app/shield");
  await page.getByRole("tab", { name: "Dependencies" }).click();
  await page.getByTestId("deps-file").setInputFiles(path.join(__dirname, "fixtures/shield/vulnerable-package-lock.json"));
  await expect(page.getByTestId("shield-report")).toBeVisible({ timeout: 90_000 });
  await page.getByTestId("watch-deps").click();

  // The package list was handed over in the tab, not through the address.
  await expect(page).toHaveURL(/\/app\/watchers\?kind=dependencies$/);
  await expect(page.getByRole("radio", { name: "Dependencies (new vulnerabilities)" })).toBeChecked();
  await expect(page.getByTestId("watch-deps-count")).toContainText("packages from vulnerable-package-lock.json");
  const id = await planApproveAndWait(page);

  const snapshot = d1<{ content: string }>(`SELECT content FROM watcher_snapshots WHERE watcher_id = ${sqlString(id)}`)[0]!.content;
  const lines = snapshot.split("\n").filter(Boolean);
  expect(lines.length).toBeGreaterThan(0);
  expect(lines[0]).toMatch(/^[@\w./-]+@\d+\.\d+\.\d+.*: [A-Z]+-[\w-]+$/);

  // Same advisories as today: nothing to report.
  expect(await runCron(id)).toBe("No meaningful change");

  // Pretend one advisory was published after the watcher started: the next check reports it alone.
  const newest = lines[lines.length - 1]!;
  d1(`UPDATE watcher_snapshots SET content = ${sqlString(lines.slice(0, -1).join("\n"))}, hash = 'old' WHERE watcher_id = ${sqlString(id)}`);
  expect(await runCron(id)).toBe("Changed");
  const event = d1<{ title: string; summary: string; details: string; model: string | null }>(`SELECT title, summary, details, model FROM watcher_events WHERE watcher_id = ${sqlString(id)} ORDER BY created_at DESC LIMIT 1`)[0]!;
  expect(event.title).toMatch(/^1 new advisory: /);
  expect(event.summary).toContain(newest);
  expect(JSON.parse(event.details).sources[0]).toBe(`https://osv.dev/vulnerability/${newest.split(": ").pop()}`);
  expect(event.model).toBeNull();
  await context.close();
});
