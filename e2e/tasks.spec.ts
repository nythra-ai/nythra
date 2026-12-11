import { expect, test, type Browser, type Page } from "@playwright/test";
import type { TaskDetail } from "@nythra/shared";
import { BASE_URL, d1, hasProviderKey, sqlString, uniqueIp, useClientIp , ownerOf, visitor } from "./support/auth";

// Tasks run in a real Cloudflare Workflow (wrangler dev) with the real model.
// A real provider can stall now and then, so a failed test gets one more try; a real bug fails both times.
// Several model calls per test, plus D1 seeding through the CLI: more time than the default.
test.describe.configure({ retries: 1, timeout: 180_000 });

function resetDay() {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM quota_usage");
  d1("DELETE FROM budget_days");
  d1("DELETE FROM settings");
}
test.beforeEach(() => resetDay());
test.afterAll(() => resetDay());

const needsModel = () => test.skip(!hasProviderKey("OPENROUTER_API_KEY"), "OPENROUTER_API_KEY is not set");

async function signedIn(browser: Browser, label: string) {
  void label;
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  const owner = await visitor(context, ip);
  return { context, owner };
}

async function guest(browser: Browser) {
  const context = await browser.newContext();
  await useClientIp(context, uniqueIp());
  const page = await context.newPage();
  await page.goto("/app/tasks");
  await expect(page.getByRole("heading", { name: "Tasks" })).toBeVisible();
  // The browser cookie comes with the first API call; make sure it is set before reading it.
  await page.evaluate(() => fetch("/api/me").then((response) => response.ok));
  return { context, page, owner: await ownerOf(context) };
}

/** Calls the API from inside the page, with its cookies, like the app does. */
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

let seq = 0;
/** A stored conversation, written straight to D1 (no model call needed to have something to summarize). */
function seedConversation(owner: string, title: string, turns: [string, string][]) {
  const id = `conv${Date.now()}${seq++}`;
  const now = Date.now();
  d1(`INSERT INTO conversations (id, owner, title, workspace, created_at, updated_at) VALUES (${sqlString(id)}, ${sqlString(owner)}, ${sqlString(title)}, NULL, ${now}, ${now})`);
  turns.forEach(([question, answer], index) => {
    const userId_ = sqlString(owner);
    const t = now + index * 10;
    d1(
      `INSERT INTO messages (id, conversation_id, owner, role, content, status, created_at) VALUES (${sqlString(`${id}u${index}`)}, ${sqlString(id)}, ${userId_}, 'user', ${sqlString(question)}, 'complete', ${t})`,
    );
    d1(
      `INSERT INTO messages (id, conversation_id, owner, role, content, reply_to, model, status, created_at) VALUES (${sqlString(`${id}a${index}`)}, ${sqlString(id)}, ${userId_}, 'assistant', ${sqlString(answer)}, ${sqlString(`${id}u${index}`)}, 'anthropic/claude-sonnet-5.5', 'complete', ${t + 1})`,
    );
  });
  return id;
}

const GARDEN: [string, string][] = [
  ["I want a small balcony garden. The guide I use is https://example.com", "Start with basil and mint, then cherry tomatoes in 20-litre pots."],
  ["We decided: basil, mint and cherry tomatoes. Budget 40 euros.", "Good choice. Water in the morning and feed the tomatoes every two weeks."],
];

/** Long enough for several "Summarize part" steps. */
const LONG: [string, string][] = Array.from({ length: 4 }, (_, i) => [
  `Question ${i + 1}: ${"Tell me more about planning a city trip with museums, food and walks. ".repeat(45)}`,
  `Answer ${i + 1}: ${"Plan mornings for museums, afternoons for walks, and book dinners ahead. ".repeat(45)}`,
]);

const taskRow = (id: string) =>
  d1<{ status: string; run: number; error: string | null }>(`SELECT status, run, error FROM tasks WHERE id = ${sqlString(id)}`)[0];
const stepRows = (id: string) =>
  d1<{ idx: number; status: string; attempts: number; cost_usd: number; action: string }>(
    `SELECT idx, status, attempts, cost_usd, action FROM task_steps WHERE task_id = ${sqlString(id)} ORDER BY idx`,
  );
const taskLedger = (subject: string) =>
  d1<{ n: number; usd: number | null }>(`SELECT COUNT(*) AS n, SUM(cost_usd) AS usd FROM ledger WHERE feature = 'task' AND subject = ${sqlString(subject)}`)[0]!;

const view = (page: Page) => page.getByTestId("task-view");

test("a task is planned, approved, runs to Done and shows its real cost", async ({ browser }) => {
  needsModel();
  const { context, owner } = await signedIn(browser, "task-run");
  // Record browser notifications instead of showing them.
  await context.addInitScript(() => {
    const shown: string[] = [];
    (window as unknown as { __notes: string[] }).__notes = shown;
    class FakeNotification {
      static permission = "granted";
      static requestPermission = async () => "granted";
      onclick: (() => void) | null = null;
      constructor(title: string, options?: { body?: string }) {
        shown.push(`${title}: ${options?.body ?? ""}`);
      }
    }
    Object.defineProperty(window, "Notification", { value: FakeNotification, configurable: true });
  });
  const conversationId = seedConversation(owner, "Balcony garden", GARDEN);
  const page = await context.newPage();
  await page.goto(`/app/chat?c=${conversationId}`);
  await page.getByTestId("summarize-task").click();

  // The plan comes first; nothing runs yet.
  await expect(page.getByTestId("plan-card")).toBeVisible();
  await expect(page).toHaveURL(/\/app\/tasks\?id=/);
  const id = new URL(page.url()).searchParams.get("id")!;
  await expect(page.getByTestId("plan-step")).toHaveCount(3);
  await expect(page.getByTestId("plan-sources")).toContainText("Balcony garden");
  await expect(page.getByTestId("plan-sources")).toContainText("example.com");
  await expect(page.getByTestId("plan-estimate")).toContainText(/about \$0\.\d{4}, at most \$0\.\d{4} \(2 AI calls\)/);
  await page.waitForTimeout(1500);
  expect(taskRow(id)!.status).toBe("proposed");
  expect(stepRows(id).every((step) => step.status === "pending" && step.attempts === 0)).toBe(true);
  expect(taskLedger(owner).n).toBe(0);

  await page.getByRole("button", { name: "Notify me in this browser" }).click();
  await expect(page.getByRole("button", { name: "Browser notifications on" })).toBeVisible();

  await page.getByRole("button", { name: "Approve" }).click();
  await expect(view(page)).toHaveAttribute("data-status", /waiting|running/);
  await expect(view(page)).toHaveAttribute("data-status", "done", { timeout: 90_000 });
  await expect(page.getByTestId("task-step")).toHaveCount(3);
  for (const step of await page.getByTestId("task-step").all()) await expect(step).toHaveAttribute("data-status", "done");
  await expect(page.getByTestId("task-result")).toContainText(/basil/i);

  // The trail: one row per step, and a total that matches the ledger's real costs.
  await expect(page.getByTestId("trail-row")).toHaveCount(3);
  await expect(page.getByTestId("task-trail")).toContainText("https://example.com/");
  await expect(page.getByTestId("task-trail")).toContainText("No AI");
  const ledger = taskLedger(owner);
  expect(ledger.n).toBe(2);
  expect(ledger.usd!).toBeGreaterThan(0);
  const shownTotal = Number((await page.getByTestId("trail-total").innerText()).replace("$", ""));
  expect(shownTotal).toBeCloseTo(ledger.usd!, 4);
  const linkStep = stepRows(id).find((step) => step.action === "check-link")!;
  expect(linkStep.cost_usd).toBe(0);

  // Told in the browser (there is no email: nobody has an account).
  await expect.poll(() => page.evaluate(() => (window as unknown as { __notes: string[] }).__notes), { timeout: 15_000 }).toEqual([
    expect.stringMatching(/^Task done: Summary of/),
  ]);

  // On the board, and in today's quota.
  await page.getByTestId("nav-tasks").click();
  await expect(page.getByRole("region", { name: "Done" }).getByTestId("task-card")).toHaveCount(1);
  await expect(page.getByTestId("quota-tasks")).toHaveText("19 of 20");
  await context.close();
});

test("no step runs without Approve, even through the API", async ({ browser }) => {
  const started = Date.now();
  const { context: g, page, owner } = await guest(browser);
  const conversationId = seedConversation(owner, "Short", [["Summarize this please, see https://example.com", "Sure."]]);
  const created = await api(page, "POST", "/tasks", {
    kind: "summarize-conversation",
    conversationId,
    start: true, // asking to skip the plan changes nothing: the default settings always show the plan
  });
  expect(created.status).toBe(201);
  const id = created.body.task.id;
  expect(created.body.task.status).toBe("proposed");

  // Nothing that could start it works before Approve.
  expect((await api(page, "POST", `/tasks/${id}/resume`)).status).toBe(409);
  // Someone else cannot approve, read or change it.
  const other = await signedIn(browser, "task-other");
  const otherPage = await other.context.newPage();
  await otherPage.goto("/app/tasks");
  for (const [method, path] of [
    ["POST", `/tasks/${id}/approve`],
    ["GET", `/tasks/${id}`],
    ["PATCH", `/tasks/${id}`],
    ["POST", `/tasks/${id}/cancel`],
    ["DELETE", `/tasks/${id}`],
  ] as const) {
    expect((await api(otherPage, method, path, {})).status, `${method} ${path}`).toBe(404);
  }
  // Forged fields do nothing: there is no way to set a status or a run.
  const forged = await api(page, "PATCH", `/tasks/${id}`, { status: "running", run: 1 });
  expect(forged.status).toBe(200);
  expect(forged.body.task.status).toBe("proposed");
  // Edit can drop the optional link check and change an instruction, not drop needed steps.
  const edited = await api(page, "PATCH", `/tasks/${id}`, { keep: [0, 2], instructions: { "2": "Answer in two sentences." } });
  expect(edited.status).toBe(200);
  expect(edited.body.task.steps.map((step) => step.action)).toEqual(["summarize-part", "final-summary"]);
  expect((await api(page, "PATCH", `/tasks/${id}`, { keep: [1] })).status).toBe(400);
  // Requests from another site are refused outright.
  const foreign = await g.request.post(`${BASE_URL}/api/tasks/${id}/approve`, { headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, data: {} });
  expect(foreign.status()).toBe(403);

  await page.waitForTimeout(2000);
  expect(taskRow(id)).toMatchObject({ status: "proposed", run: 0 });
  expect(stepRows(id).every((step) => step.status === "pending" && step.attempts === 0)).toBe(true);
  expect(d1(`SELECT id FROM ledger WHERE feature = 'task' AND instr(subject, 'guest:') = 1 AND created_at > ${started}`)).toEqual([]);

  // Cancel before approval: it can never run.
  expect((await api(page, "POST", `/tasks/${id}/cancel`)).body.task.status).toBe("cancelled");
  expect((await api(page, "POST", `/tasks/${id}/approve`)).status).toBe(409);
  await g.close();
  await other.context.close();
});

test("Cancel stops a running task, and a browser runs at most 3 tasks at a time", async ({ browser }) => {
  needsModel();
  const { context, page, owner } = await guest(browser);
  const first = await api(page, "POST", "/tasks", { kind: "summarize-conversation", conversationId: seedConversation(owner, "Trip", LONG) });
  const second = await api(page, "POST", "/tasks", { kind: "summarize-conversation", conversationId: seedConversation(owner, "Garden", GARDEN) });
  expect(first.status, JSON.stringify(first.body)).toBe(201);
  expect(second.status, JSON.stringify(second.body)).toBe(201);
  const id = first.body.task.id;
  expect(first.body.task.steps.length).toBeGreaterThanOrEqual(4);

  await page.goto(`/app/tasks?id=${id}`);
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(view(page)).toHaveAttribute("data-status", "running", { timeout: 20_000 });
  // At most 3 at once: with two more already running (written straight to D1), the next is refused.
  for (const n of [1, 2]) {
    d1(
      `INSERT INTO tasks (id, owner, kind, title, status, input, sources, permissions, estimate, created_at, updated_at)
       VALUES (${sqlString(`${id}-busy${n}`)}, ${sqlString(owner)}, 'summarize-conversation', 'Busy', 'running', '{}', '[]', '{}', '{}', ${Date.now()}, ${Date.now()})`,
    );
  }
  const refused = await api(page, "POST", `/tasks/${second.body.task.id}/approve`);
  expect(refused.status).toBe(429);
  expect(refused.body.error).toContain("3 tasks at once");
  d1(`DELETE FROM tasks WHERE instr(id, ${sqlString(`${id}-busy`)}) = 1`);

  await expect(page.getByTestId("task-step").first()).toHaveAttribute("data-status", /running|done/);
  await page.getByRole("button", { name: "Cancel task" }).click();
  await expect(view(page)).toHaveAttribute("data-status", "cancelled");

  // The step that was running stops within seconds and records what it cost (OpenRouter reports
  // the cost of a cut-off answer a moment later). After that, nothing moves: no new steps, no new costs.
  await expect.poll(() => stepRows(id).some((step) => step.status === "running"), { timeout: 30_000 }).toBe(false);
  await page.waitForTimeout(1000);
  const settled = stepRows(id);
  const ledgerAfter = d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger WHERE feature = 'task'")[0]!.n;
  await page.waitForTimeout(5000);
  expect(stepRows(id)).toEqual(settled);
  expect(d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger WHERE feature = 'task'")[0]!.n).toBe(ledgerAfter);
  expect(settled.filter((step) => step.status === "done").length).toBeLessThan(settled.length);
  expect(settled.at(-1)!.status).toBe("pending");
  expect(taskRow(id)!.status).toBe("cancelled");
  await context.close();
});

test("a task that fails at step 2 resumes from step 2 without paying for step 1 again", async ({ browser }) => {
  needsModel();
  const { context, owner } = await signedIn(browser, "task-resume");
  const conversationId = seedConversation(owner, "Garden", GARDEN);
  const page = await context.newPage();
  await page.goto("/app/tasks");
  // testFailStep is accepted only by development Workers: the first run fails at that step.
  const created = await api(page, "POST", "/tasks", { kind: "summarize-conversation", conversationId, testFailStep: 2 });
  const id = created.body.task.id;
  await page.goto(`/app/tasks?id=${id}`);
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(view(page)).toHaveAttribute("data-status", "failed", { timeout: 60_000 });
  await expect(page.getByTestId("task-error")).toContainText("Step 2 failed");
  const steps = page.getByTestId("task-step");
  await expect(steps.nth(0)).toHaveAttribute("data-status", "done");
  await expect(steps.nth(1)).toHaveAttribute("data-status", "failed");
  await expect(steps.nth(2)).toHaveAttribute("data-status", "pending");
  const before = stepRows(id);
  const ledgerBefore = taskLedger(owner);
  expect(ledgerBefore.n).toBe(1);

  await page.getByRole("button", { name: "Resume" }).click();
  await expect(view(page)).toHaveAttribute("data-status", "done", { timeout: 90_000 });
  const after = stepRows(id);
  // Step 1 kept its checkpoint: not run again, same cost. Step 2 ran a second time.
  expect(after[0]).toEqual(before[0]);
  expect(after[1]).toMatchObject({ status: "done", attempts: 2 });
  expect(after[2]).toMatchObject({ status: "done", attempts: 1 });
  expect(taskRow(id)).toMatchObject({ status: "done", run: 2 });
  // One more AI call (the final summary), not two.
  expect(taskLedger(owner).n).toBe(2);
  await context.close();
});

test("a blocked site really blocks the step, and the task resumes once it is allowed", async ({ browser }) => {
  needsModel();
  const { context, owner } = await signedIn(browser, "task-block");
  const conversationId = seedConversation(owner, "Garden", GARDEN);
  const page = await context.newPage();
  await page.goto(`/app/chat?c=${conversationId}`);
  await page.getByTestId("summarize-task").click();
  await expect(page.getByTestId("plan-card")).toBeVisible();
  const id = new URL(page.url()).searchParams.get("id")!;

  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Never these sites").fill("example.com");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByTestId("plan-permissions")).toHaveText("never these sites: example.com");
  await page.getByRole("button", { name: "Approve" }).click();

  await expect(view(page)).toHaveAttribute("data-status", "failed", { timeout: 60_000 });
  await expect(page.getByTestId("task-error")).toContainText("Blocked by your permissions: example.com is on your blocked list.");
  const steps = page.getByTestId("task-step");
  await expect(steps.nth(0)).toHaveAttribute("data-status", "done");
  await expect(steps.nth(1)).toHaveAttribute("data-status", "blocked");
  await expect(steps.nth(2)).toHaveAttribute("data-status", "pending");
  expect(stepRows(id)[1]).toMatchObject({ status: "blocked", attempts: 0 });

  // Allow it, resume: the link is checked and the task finishes.
  await page.getByLabel("Never these sites").fill("");
  await page.getByRole("button", { name: "Save permissions" }).click();
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(view(page)).toHaveAttribute("data-status", "done", { timeout: 90_000 });
  expect(stepRows(id).map((step) => step.status)).toEqual(["done", "done", "done"]);
  await context.close();
});

test("'only my files' in the account defaults blocks websites in new tasks", async ({ browser }) => {
  needsModel();
  const { context, owner } = await signedIn(browser, "task-prefs");
  const page = await context.newPage();
  await page.goto("/app/account");
  await page.getByLabel("Only use my own material by default (no websites)").check();
  await page.getByRole("button", { name: "Save task settings" }).click();
  await expect(page.getByText("Saved. New tasks will use these settings.")).toBeVisible();

  const conversationId = seedConversation(owner, "Garden", GARDEN);
  const created = await api(page, "POST", "/tasks", { kind: "summarize-conversation", conversationId });
  expect(created.body.task.permissions.onlyMyFiles).toBe(true);
  expect(created.body.task.emailsUpdates).toBe(false);
  await page.goto(`/app/tasks?id=${created.body.task.id}`);
  await expect(page.getByTestId("plan-permissions")).toContainText("only your own material");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(view(page)).toHaveAttribute("data-status", "failed", { timeout: 60_000 });
  await expect(page.getByTestId("task-error")).toContainText("Only my files");
  await context.close();
});

test("deleting everything from this browser removes its tasks and stops a running one", async ({ browser }) => {
  needsModel();
  const { context, owner } = await signedIn(browser, "task-delete");
  const conversationId = seedConversation(owner, "Trip", LONG);
  const page = await context.newPage();
  await page.goto("/app/tasks");
  const created = await api(page, "POST", "/tasks", { kind: "summarize-conversation", conversationId });
  const id = created.body.task.id;
  expect((await api(page, "POST", `/tasks/${id}/approve`)).status).toBe(200);
  await expect.poll(() => taskRow(id)?.status, { timeout: 20_000 }).toBe("running");

  const deleted = await context.request.post("/api/browser/delete", { headers: { Origin: BASE_URL }, data: { confirm: "DELETE" } });
  expect(deleted.status()).toBe(200);
  expect(d1(`SELECT id FROM tasks WHERE owner = ${sqlString(owner)}`)).toEqual([]);
  expect(d1(`SELECT task_id FROM task_steps WHERE task_id = ${sqlString(id)}`)).toEqual([]);
  expect(d1(`SELECT owner FROM browser_prefs WHERE owner = ${sqlString(owner)}`)).toEqual([]);
  // The run notices and stops; whatever it was paying for is recorded without pointing at the person.
  await page.waitForTimeout(8000);
  expect(d1(`SELECT task_id FROM task_steps WHERE task_id = ${sqlString(id)}`)).toEqual([]);
  expect(d1(`SELECT id FROM ledger WHERE subject = ${sqlString(owner)}`)).toEqual([]);
  await context.close();
});

test("the daily clean-up deletes the data of browsers unseen for 90 days, and keeps everything else", async ({ request }) => {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.now();
  // [task id prefix, owner, task age in days, last seen days ago (null = never recorded), kept?]
  const cases = [
    ["gone", `guest:e2e-gone-${now}`, 100, 95, false],
    ["seen", `guest:e2e-seen-${now}`, 100, 1, true],
    ["young", `guest:e2e-young-${now}`, 10, null, true],
    ["legacy", `guest:e2e-legacy-${now}`, 100, null, false],
  ] as const;
  for (const [prefix, owner, age, seen] of cases) {
    const taskId = `${prefix}${now}`;
    const created = now - age * day;
    d1(
      `INSERT INTO tasks (id, owner, kind, title, status, input, sources, permissions, estimate, created_at, updated_at)
       VALUES (${sqlString(taskId)}, ${sqlString(owner)}, 'summarize-conversation', 'T', 'done', '{}', '[]', '{}', '{}', ${created}, ${created})`,
    );
    d1(`INSERT INTO task_steps (task_id, idx, title, detail, action, resources, uses_ai, optional) VALUES (${sqlString(taskId)}, 0, 't', 'd', 'final-summary', '[]', 1, 0)`);
    d1(`INSERT INTO conversations (id, owner, title, created_at, updated_at) VALUES (${sqlString(`c-${taskId}`)}, ${sqlString(owner)}, 'C', ${created}, ${created})`);
    if (seen !== null) d1(`INSERT INTO browsers (owner, last_seen_at) VALUES (${sqlString(owner)}, ${now - seen * day})`);
  }
  // Runs the Worker's scheduled handler, as the daily cron would.
  expect((await request.get(`${BASE_URL}/cdn-cgi/local/scheduled`)).ok()).toBe(true);
  await expect.poll(() => d1(`SELECT id FROM tasks WHERE id = ${sqlString(`gone${now}`)}`).length).toBe(0);
  for (const [prefix, owner, , , kept] of cases) {
    const taskId = `${prefix}${now}`;
    expect(d1(`SELECT id FROM tasks WHERE id = ${sqlString(taskId)}`).length, prefix).toBe(kept ? 1 : 0);
    expect(d1(`SELECT task_id FROM task_steps WHERE task_id = ${sqlString(taskId)}`).length, prefix).toBe(kept ? 1 : 0);
    expect(d1(`SELECT id FROM conversations WHERE owner = ${sqlString(owner)}`).length, prefix).toBe(kept ? 1 : 0);
  }
  expect(d1(`SELECT owner FROM browsers WHERE owner = ${sqlString(cases[0][1])}`)).toEqual([]);
});
