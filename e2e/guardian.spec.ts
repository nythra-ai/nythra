import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN_EMAIL, d1, operatorEmail, signIn, sqlString, uniqueIp, useClientIp } from "./support/auth";

// Guardians + timelock, the public Status page and the Limitations page.
test.describe.configure({ mode: "serial", retries: 1, timeout: 150_000 });

const G1 = "guardian-1-e2e@example.test";
const G2 = "guardian-2-e2e@example.test";

function clean() {
  d1("DELETE FROM guardian_proposals");
  d1("DELETE FROM settings");
  d1("DELETE FROM rate_limits");
}
test.beforeEach(() => clean());
test.afterAll(async () => {
  clean();
  // Overrides are cached for 5 seconds in the Worker; let that pass before other specs run.
  await new Promise((resolve) => setTimeout(resolve, 6000));
});

async function as(browser: Browser, email: string) {
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  await signIn(context.request, email, ip);
  const page = await context.newPage();
  await page.goto("/app");
  return { context, page };
}

const call = (page: Page, method: string, target: string, body: unknown = {}) =>
  page.evaluate(
    async ([verb, url, data]) => {
      const response = await fetch(url as string, { method: verb as string, headers: { "Content-Type": "application/json" }, body: verb === "GET" ? undefined : JSON.stringify(data) });
      return { status: response.status, body: await response.json().catch(() => null) };
    },
    [method, target, body] as const,
  );
const advance = (page: Page, hours: number) => call(page, "POST", "/api/dev/clock", { advanceHours: hours });

test("Pause is instant; Unpause needs two guardians (no timelock); only admins and guardians see the page; Status follows it", async ({ browser }) => {
  // A visitor (nobody signs in) and the Guardians page.
  const outsiderContext = await browser.newContext();
  await useClientIp(outsiderContext, uniqueIp());
  const outsider = { context: outsiderContext, page: await outsiderContext.newPage() };
  await outsider.page.goto("/app");
  expect((await call(outsider.page, "GET", "/api/guardian")).status).toBe(404);
  await outsider.page.goto("/app/guardian");
  await expect(outsider.page.getByText("This page is not available.")).toBeVisible();

  const statusView = await (await browser.newContext()).newPage();
  await statusView.goto("/status");
  await expect(statusView.getByTestId("status-api")).toHaveAttribute("data-ok", "yes");
  await expect(statusView.getByTestId("status-paused")).toHaveAttribute("data-paused", "no");
  await expect(statusView.getByTestId("status-workspace")).toHaveCount(8);

  const admin = await as(browser, ADMIN_EMAIL);
  expect((await call(admin.page, "POST", "/api/admin/pause", { paused: true })).status).toBe(200);
  await statusView.reload();
  await expect(statusView.getByTestId("status-paused")).toHaveAttribute("data-paused", "yes");
  await expect(statusView.locator('[data-testid="status-workspace"][data-id="research"]')).toHaveAttribute("data-state", "unavailable");
  await expect(statusView.locator('[data-testid="status-workspace"][data-id="shield"]')).toHaveAttribute("data-state", "operational");
  await expect(statusView.locator('[data-testid="status-incident"][data-kind="paused"]').first()).toHaveAttribute("data-open", "yes");

  // Unpause is no longer one admin's button.
  const direct = await call(admin.page, "POST", "/api/admin/pause", { paused: false });
  expect(direct.status).toBe(403);
  await admin.page.goto("/app/admin");
  await admin.page.getByTestId("propose-unpause").click();
  await expect(admin.page).toHaveURL(/\/app\/guardian/);
  await admin.page.getByLabel("Propose a change").selectOption("unpause");
  await admin.page.getByRole("button", { name: "Propose" }).click();
  const proposal = admin.page.getByTestId("proposal").first();
  await expect(proposal).toHaveAttribute("data-status", "pending");
  await expect(proposal.getByRole("button", { name: "Approve" })).toHaveCount(0); // the admin is not a guardian
  const [row] = d1<{ id: string }>("SELECT id FROM guardian_proposals");
  expect((await call(admin.page, "POST", `/api/guardian/proposals/${row!.id}/approve`)).status).toBe(403);
  // Guardians were told by email.
  const mail = await call(admin.page, "GET", `/api/dev/outbox?to=${encodeURIComponent(G1)}`);
  expect(mail.body.messages[0].subject).toBe("Nythra: a guardian approval is needed");

  const g1 = await as(browser, G1);
  await g1.page.goto("/app/guardian");
  await g1.page.getByTestId("proposal").first().getByRole("button", { name: "Approve" }).click();
  await expect(g1.page.getByTestId("proposal").first().getByTestId("proposal-state")).toContainText("1 of 2 approvals");
  expect((await call(g1.page, "POST", `/api/guardian/proposals/${row!.id}/approve`)).status).toBe(409);
  await statusView.reload();
  await expect(statusView.getByTestId("status-paused")).toHaveAttribute("data-paused", "yes");

  const g2 = await as(browser, G2);
  await g2.page.goto("/app/guardian");
  await g2.page.getByTestId("proposal").first().getByRole("button", { name: "Approve" }).click();
  await expect(g2.page.getByTestId("guardian-notice")).toHaveText("Unpaused.");
  await expect(g2.page.getByTestId("proposal").first()).toHaveAttribute("data-status", "executed");
  await statusView.reload();
  await expect(statusView.getByTestId("status-paused")).toHaveAttribute("data-paused", "no");
  await expect(statusView.locator('[data-testid="status-incident"][data-kind="paused"]').first()).toHaveAttribute("data-open", "no");

  const audit = d1<{ action: string }>(`SELECT action FROM audit_log WHERE action LIKE 'guardian.%' OR action IN ('admin.pause', 'admin.unpause') ORDER BY created_at DESC LIMIT 6`).map((item) => item.action);
  expect(audit).toEqual(expect.arrayContaining(["guardian.execute", "admin.unpause", "guardian.approve", "guardian.propose", "admin.pause"]));
  for (const session of [outsider, admin, g1, g2]) await session.context.close();
  await statusView.context().close();
});

test("a limits change waits for two approvals and then the full 24-hour timelock", async ({ browser }) => {
  const admin = await as(browser, ADMIN_EMAIL);
  await call(admin.page, "POST", "/api/dev/clock", { reset: true });
  const proposed = await call(admin.page, "POST", "/api/guardian/proposals", { action: "set-limits", patch: { user: { researchPerDay: 7 } } });
  expect(proposed.status).toBe(201);
  const id = proposed.body.id as string;
  expect((await call(admin.page, "POST", `/api/guardian/proposals/${id}/execute`)).body.error).toContain("approvals first");
  // Nonsense changes are refused before anyone has to look at them.
  expect((await call(admin.page, "POST", "/api/guardian/proposals", { action: "set-limits", patch: { user: { notALimit: 3 } } })).status).toBe(400);

  const g1 = await as(browser, G1);
  const g2 = await as(browser, G2);
  await call(g1.page, "POST", `/api/guardian/proposals/${id}/approve`);
  const second = await call(g2.page, "POST", `/api/guardian/proposals/${id}/approve`);
  expect(second.body.status).toBe("approved");
  const unlock = new Date(second.body.unlockAt).getTime();
  expect(unlock - Date.now()).toBeGreaterThan(23.9 * 3_600_000);

  expect((await call(g1.page, "POST", `/api/guardian/proposals/${id}/execute`)).body.error).toContain("timelock");
  await advance(admin.page, 23.5);
  expect((await call(g1.page, "POST", `/api/guardian/proposals/${id}/execute`)).status).toBe(409);
  await advance(admin.page, 0.6);
  await g1.page.goto("/app/guardian");
  await g1.page.getByTestId("proposal").first().getByRole("button", { name: "Run it now" }).click();
  await expect(g1.page.getByTestId("guardian-notice")).toHaveText("New limits in force.");
  const state = await call(admin.page, "GET", "/api/guardian");
  expect(state.body.limits.user.researchPerDay).toBe(7);
  // The new number is what the quota meter shows.
  await expect.poll(async () => (await call(admin.page, "GET", "/api/status")).body.quotas.find((item: { kind: string }) => item.kind === "research")?.limit).toBe(7);
  for (const session of [admin, g1, g2]) await session.context.close();
});

test("a key change is stored encrypted and never shown; deleting someone's data waits out the timelock; cancel and expiry close proposals", async ({ browser }) => {
  const admin = await as(browser, ADMIN_EMAIL);
  await call(admin.page, "POST", "/api/dev/clock", { reset: true });
  const g1 = await as(browser, G1);
  const g2 = await as(browser, G2);
  const approveBoth = async (id: string) => {
    await call(g1.page, "POST", `/api/guardian/proposals/${id}/approve`);
    return call(g2.page, "POST", `/api/guardian/proposals/${id}/approve`);
  };

  // Replace a key (Resend: in development email stays in the outbox, so nothing else changes).
  const secret = ["re", "test", "e2e", "key", Date.now()].join("_");
  const key = await call(admin.page, "POST", "/api/guardian/proposals", { action: "set-key", name: "RESEND_API_KEY", value: secret });
  expect(key.status).toBe(201);
  expect(JSON.stringify(d1("SELECT params, summary FROM guardian_proposals"))).not.toContain(secret);
  expect(JSON.stringify((await call(admin.page, "GET", "/api/guardian")).body)).not.toContain(secret);
  await approveBoth(key.body.id);
  await advance(admin.page, 24.1);
  expect((await call(admin.page, "POST", `/api/guardian/proposals/${key.body.id}/execute`)).body.result).toBe("RESEND_API_KEY replaced.");
  const [stored] = d1<{ value: string }>("SELECT value FROM settings WHERE key = 'override:key:RESEND_API_KEY'");
  expect(stored!.value).toMatch(/^v1\./);
  expect(stored!.value).not.toContain(secret);
  expect(d1<{ params: string }>(`SELECT params FROM guardian_proposals WHERE id = ${sqlString(key.body.id)}`)[0]!.params).toBe("{}");

  // Delete another person's data.
  // Only operators have accounts now; one of them is the account to delete.
  const victimEmail = operatorEmail(6);
  const victim = await as(browser, victimEmail);
  const removal = await call(admin.page, "POST", "/api/guardian/proposals", { action: "delete-user", email: victimEmail });
  const summary = d1<{ summary: string }>(`SELECT summary FROM guardian_proposals WHERE id = ${sqlString(removal.body.id)}`)[0]!.summary;
  expect(summary).not.toContain(victimEmail);
  await approveBoth(removal.body.id);
  expect(d1(`SELECT id FROM users WHERE email = ${sqlString(victimEmail)}`)).toHaveLength(1);
  await advance(admin.page, 24.1);
  expect((await call(g2.page, "POST", `/api/guardian/proposals/${removal.body.id}/execute`)).body.result).toBe("The account and its data were deleted.");
  expect(d1(`SELECT id FROM users WHERE email = ${sqlString(victimEmail)}`)).toEqual([]);
  expect((await call(victim.page, "GET", "/api/me")).body.user).toBeNull();
  expect(JSON.stringify(d1(`SELECT params, summary, result FROM guardian_proposals WHERE id = ${sqlString(removal.body.id)}`))).not.toContain(victimEmail);

  // Cancel: a guardian stops it, and nobody can approve it afterwards.
  const admins = await call(admin.page, "POST", "/api/guardian/proposals", { action: "set-admins", emails: ["someone-else@example.test"] });
  expect((await call(g1.page, "POST", `/api/guardian/proposals/${admins.body.id}/cancel`)).body.status).toBe("cancelled");
  expect((await call(g2.page, "POST", `/api/guardian/proposals/${admins.body.id}/approve`)).status).toBe(409);
  expect((await call(admin.page, "GET", "/api/guardian")).body.you.admin).toBe(true);

  // Expiry: a proposal nobody approves within 7 days closes by itself.
  const stale = await call(admin.page, "POST", "/api/guardian/proposals", { action: "unpause" });
  await advance(admin.page, 7 * 24 + 1);
  const list = (await call(admin.page, "GET", "/api/guardian")).body.proposals as { id: string; status: string }[];
  expect(list.find((item) => item.id === stale.body.id)!.status).toBe("expired");
  expect((await call(g1.page, "POST", `/api/guardian/proposals/${stale.body.id}/approve`)).status).toBe(409);
  for (const session of [admin, g1, g2, victim]) await session.context.close();
});

test("the Limitations page lists the same limits as the landing page", async ({ page }) => {
  const stage = readFileSync(path.join(__dirname, "../web/src/components/scene/stage.ts"), "utf8");
  const block = stage.slice(stage.indexOf("export const LIMITS = ["), stage.indexOf("];", stage.indexOf("export const LIMITS = [")));
  const limits = [...block.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  expect(limits.length).toBeGreaterThan(3);
  await page.goto("/limitations");
  await expect(page.getByTestId("limits-list").locator("li")).toHaveText(limits);
  await expect(page.getByText("No sign-up. Each browser can use, every day: 30 messages")).toBeVisible();
});
