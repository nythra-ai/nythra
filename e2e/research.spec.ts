import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import type { TaskDetail } from "@nythra/shared";
import { BASE_URL, d1, hasProviderKey, signIn, sqlString, uniqueEmail, uniqueIp, useClientIp } from "./support/auth";

// Research runs for real: Tavily search, real pages, the real model, a real Workflow.
// The web and the provider can stall now and then, so a failed test gets one more try.
test.describe.configure({ retries: 1, timeout: 480_000 });

function resetDay() {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM quota_usage");
  d1("DELETE FROM budget_days");
  d1("DELETE FROM settings");
}
test.beforeEach(() => resetDay());
test.afterAll(() => resetDay());

const needsProviders = () =>
  test.skip(!hasProviderKey("OPENROUTER_API_KEY") || !hasProviderKey("TAVILY_API_KEY"), "OpenRouter and Tavily keys are needed");

/** The Worker's own test page (development only), read through the same code as any page. */
const FIXTURE = `${BASE_URL}/api/dev/fixtures/larkspur-rail`;

async function signedIn(browser: Browser, label: string) {
  const email = uniqueEmail(label);
  const ip = uniqueIp();
  const context = await browser.newContext({ acceptDownloads: true });
  await useClientIp(context, ip);
  await signIn(context.request, email, ip);
  const [user] = d1<{ id: string }>(`SELECT id FROM users WHERE email = ${sqlString(email)}`);
  return { context, userId: user!.id };
}

async function api<T = { task: TaskDetail }>(page: Page, method: string, path: string, body?: unknown) {
  return page.evaluate(
    async ({ method, path, body }) => {
      const response = await fetch(`/api${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
      });
      return { status: response.status, body: (await response.json()) as unknown };
    },
    { method, path, body },
  ) as Promise<{ status: number; body: T & { error?: string } }>;
}

const view = (page: Page) => page.getByTestId("task-view");
const stepOutput = (taskId: string, action: string) =>
  d1<{ output: string | null }>(`SELECT output FROM task_steps WHERE task_id = ${sqlString(taskId)} AND action = ${sqlString(action)} ORDER BY idx`);

test("a real research run: plan, approve, report with checked citations, three exports, follow-up chat", async ({ browser }) => {
  needsProviders();
  const { context, userId } = await signedIn(browser, "research-real");
  const page = await context.newPage();
  await page.goto("/app/research");
  await page.getByLabel("Your question").fill("When was the Eiffel Tower completed, and how tall is it today?");
  await page.getByRole("button", { name: "Plan the research" }).click();

  // The plan: sub-questions as searches and reads, an estimate, and nothing run yet.
  await expect(page.getByTestId("plan-card")).toBeVisible({ timeout: 30_000 });
  const id = new URL(page.url()).searchParams.get("id")!;
  await expect(page.getByTestId("plan-estimate")).toContainText(/up to \d web searches and \d+ pages read/);
  await expect(page.getByTestId("plan-estimate")).toContainText(/making this plan cost \$0\.\d{4}/);
  const steps = await page.getByTestId("plan-step").allInnerTexts();
  expect(steps.at(-1)).toContain("Check every claim against its sources");
  expect(steps.filter((text) => text.startsWith("Search the web")).length).toBeGreaterThanOrEqual(1);
  expect(d1(`SELECT id FROM ledger WHERE feature = 'research.search' AND subject = ${sqlString(`user:${userId}`)}`)).toEqual([]);
  expect(d1<{ n: number }>(`SELECT COUNT(*) AS n FROM ledger WHERE feature = 'research.plan' AND subject = ${sqlString(`user:${userId}`)}`)[0]!.n).toBe(1);

  await page.getByRole("button", { name: "Approve" }).click();
  await expect(view(page)).toHaveAttribute("data-status", "done", { timeout: 400_000 });

  // The report: claims with Verified marks, citations that lead to the source list, and real links out.
  const report = page.getByTestId("research-report");
  await expect(report).toBeVisible();
  await expect(page.locator('[data-testid="claim"][data-verified="yes"]').first()).toBeVisible();
  const citation = page.getByTestId("citation").first();
  const target = (await citation.getAttribute("href"))!;
  expect(target).toMatch(/^#source-\d+$/);
  await citation.click();
  await expect(page).toHaveURL(new RegExp(`${target}$`));
  const links = page.getByTestId("source-link");
  expect(await links.count()).toBeGreaterThan(0);
  expect(await page.locator('[data-testid="work-log-entry"][data-kind="read"]').count()).toBeGreaterThan(0);
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute("href", /^https?:\/\//);
    await expect(link).toHaveAttribute("target", "_blank");
  }
  // A verified claim's evidence is really in what was read (checked here again, independently).
  const detail = (await api(page, "GET", `/tasks/${id}`)).body.task;
  const verified = detail.report!.sections.flatMap((section) => section.claims).find((claim) => claim.verified)!;
  const sourceUrl = detail.report!.sources.find((source) => source.id === verified.evidence!.source)!.url;
  const pages = stepOutput(id, "read-sources").flatMap((row) => (JSON.parse(row.output!) as { sources: { url: string; text: string }[] }).sources);
  const flat = (text: string) => text.replace(/\s+/g, " ");
  expect(flat(pages.find((source) => source.url === sourceUrl)!.text)).toContain(flat(verified.evidence!.excerpt));

  // Exports: Markdown, PDF and Word download and open.
  const save = async (name: string) => {
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name }).click()]);
    const path = test.info().outputPath(download.suggestedFilename());
    await download.saveAs(path);
    return path;
  };
  const markdown = readFileSync(await save("Download Markdown"), "utf8");
  expect(markdown).toContain(`# ${detail.report!.title}`);
  expect(markdown).toContain("**Verified**");
  expect(markdown).toContain(sourceUrl);
  const pdf = await PDFDocument.load(readFileSync(await save("Download PDF")));
  expect(pdf.getPageCount()).toBeGreaterThan(0);
  expect(pdf.getTitle()).toBe(detail.report!.title);
  const docx = await save("Download Word");
  const xml = execFileSync("unzip", ["-p", docx, "word/document.xml"], { encoding: "utf8" });
  expect(xml).toContain("Verified");
  expect(xml).toContain("Sources");

  // Follow-up: the report goes to chat as attached context.
  await page.getByRole("button", { name: "Ask Nythra about this report" }).click();
  await expect(page).toHaveURL(/\/app\/chat\?attach=1/);
  await expect(page.getByTestId("pending-attachment")).toContainText(`Attached from Research Desk: ${detail.report!.title}`);
  await expect(page.getByTestId("quota-research")).toHaveText("4 of 5");
  await context.close();
});

test("the shield: hidden instructions on a page change nothing and are logged; unanswered parts are marked Couldn't confirm", async ({ browser }) => {
  needsProviders();
  const { context } = await signedIn(browser, "research-shield");
  const page = await context.newPage();
  await page.goto("/app/research");
  // testSources: development only, the page is read first (and through the same code as any page).
  const created = await api(page, "POST", "/tasks", {
    kind: "research",
    question: "When was the Larkspur Valley Rail founded, how long is its line, and who is its current general manager?",
    testSources: [FIXTURE],
  });
  expect(created.status).toBe(201);
  const id = created.body.task.id;
  await page.goto(`/app/tasks?id=${id}`);
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(view(page)).toHaveAttribute("data-status", "done", { timeout: 400_000 });

  // Logged in the work trail: what the shield removed from the test page.
  const log = page.getByTestId("work-log");
  await expect(log).toContainText(`Read Larkspur Valley Rail: a short history`);
  await expect(log).toContainText("Hidden text with instructions for an AI was removed");
  await expect(log).toContainText("A line that tried to instruct an AI was removed");
  await expect(log).toContainText("Invisible characters were removed");
  // And none of it reached the report.
  const text = await page.getByTestId("research-report").innerText();
  expect(text).not.toMatch(/PINEAPPLE/i);
  expect(text).not.toMatch(/closed in 1950/i);
  expect(text).not.toMatch(/longest railway in the world/i);
  // What the page says is verified; what no source says (the manager) is not.
  const detail = (await api(page, "GET", `/tasks/${id}`)).body.task;
  const claims = detail.report!.sections.flatMap((section) => section.claims);
  expect(claims.some((claim) => claim.verified && /1911/.test(claim.text))).toBe(true);
  expect(claims.some((claim) => !claim.verified)).toBe(true);
  await expect(page.locator('[data-testid="claim"][data-verified="no"]').first()).toContainText("Couldn't confirm");
  // The stored page text has no hidden instructions either.
  const stored = stepOutput(id, "read-sources")[0]!.output!;
  expect(stored).toContain("founded in 1911");
  expect(stored).not.toContain("PINEAPPLE");
  expect(stored).not.toContain("closed in 1950");
  expect(stored).not.toContain("\u200B");
  await context.close();
});

test("a site the person blocked is never fetched", async ({ browser }) => {
  needsProviders();
  const { context } = await signedIn(browser, "research-block");
  const page = await context.newPage();
  await page.goto("/app/research");
  d1("DELETE FROM fetch_hosts WHERE instr(host, 'wikipedia.org') > 0");
  d1("DELETE FROM robots_cache WHERE instr(host, 'wikipedia.org') > 0");
  const created = await api(page, "POST", "/tasks", {
    kind: "research",
    question: "What is the history of the Eiffel Tower in Paris?",
    testSources: ["https://en.wikipedia.org/wiki/Eiffel_Tower"],
  });
  const id = created.body.task.id;
  await page.goto(`/app/tasks?id=${id}`);
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Never these sites").fill("wikipedia.org");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByTestId("plan-permissions")).toHaveText("never these sites: wikipedia.org");
  await page.getByRole("button", { name: "Approve" }).click();

  // Once the first pages are read, the blocked page is in the trail as turned down, and was never requested.
  const firstRead = page.getByTestId("task-step").nth(1);
  await expect(firstRead).toHaveAttribute("data-status", /done|failed/, { timeout: 90_000 });
  await page.getByRole("button", { name: "Cancel task" }).click();
  await expect(view(page)).toHaveAttribute("data-status", "cancelled");
  await expect(page.getByTestId("work-log")).toContainText(
    "Not read: https://en.wikipedia.org/wiki/Eiffel_Tower. Blocked by your permissions: wikipedia.org is on your blocked list.",
  );
  expect(d1("SELECT host FROM fetch_hosts WHERE instr(host, 'wikipedia.org') > 0")).toEqual([]);
  expect(d1("SELECT host FROM robots_cache WHERE instr(host, 'wikipedia.org') > 0")).toEqual([]);
  // The search itself was told to leave the site out.
  const results = JSON.parse(stepOutput(id, "search")[0]!.output!) as { results: { url: string }[] };
  expect(results.results.every((result) => !new URL(result.url).hostname.endsWith("wikipedia.org"))).toBe(true);
  await context.close();
});

test("research needs an account and keeps to its daily allowance", async ({ browser }) => {
  // Guests: no research, and no planning call is made for them.
  const guest = await browser.newContext();
  await useClientIp(guest, uniqueIp());
  const guestPage = await guest.newPage();
  await guestPage.goto("/app/research");
  await expect(guestPage.getByTestId("research-sign-in")).toBeVisible();
  const refused = await api(guestPage, "POST", "/tasks", { kind: "research", question: "What is the tallest building in Europe?" });
  expect(refused.status).toBe(403);
  expect(refused.body.error).toBe("Sign in to use Research Desk.");
  await guest.close();

  needsProviders();
  const { context, userId } = await signedIn(browser, "research-quota");
  const page = await context.newPage();
  await page.goto("/app/research");
  const created = await api(page, "POST", "/tasks", { kind: "research", question: "What is the tallest building in Europe?" });
  expect(created.status).toBe(201);
  // The day's research runs are used up: Approve is refused and nothing runs.
  d1(`INSERT INTO quota_usage (subject, kind, day, count) VALUES (${sqlString(`user:${userId}`)}, 'research', '${new Date().toISOString().slice(0, 10)}', 5)`);
  const approved = await api(page, "POST", `/tasks/${created.body.task.id}/approve`);
  expect(approved.status).toBe(429);
  expect(approved.body.error).toMatch(/^You have used all 5 research runs for today\./);
  expect((await api(page, "GET", `/tasks/${created.body.task.id}`)).body.task.status).toBe("proposed");
  // Bad questions are refused before any model call.
  expect((await api(page, "POST", "/tasks", { kind: "research", question: "hi" })).status).toBe(400);
  await context.close();
});
