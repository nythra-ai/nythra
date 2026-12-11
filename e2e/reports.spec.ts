import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL, BASE_URL, d1, signIn, sqlString, uniqueIp, useClientIp, visitor } from "./support/auth";

// "Report a problem": a visitor sends a report, an admin reads it and closes it; a shared page links to it.
test.describe.configure({ retries: 1 });
test.beforeEach(() => d1("DELETE FROM rate_limits"));

test("a report reaches the admin panel, can be closed, and is deleted with the browser's data", async ({ browser }) => {
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  const owner = await visitor(context, ip);
  const page = await context.newPage();
  const marker = `Broken export ${Date.now()}`;

  await page.goto("/report");
  await page.getByLabel("What are you reporting?").selectOption("broken");
  await page.getByLabel("What happened?").fill(`${marker}: the PDF download in File Lab opens an empty file.`);
  await page.getByLabel("How can we reach you? (optional)").fill("reporter@example.test");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByTestId("report-sent")).toContainText("has reached the people who run Nythra");
  const [row] = d1<{ id: string; kind: string; contact: string }>(`SELECT id, kind, contact FROM reports WHERE owner = ${sqlString(owner)}`);
  expect(row).toMatchObject({ kind: "broken", contact: "reporter@example.test" });

  // Too short, or an unknown kind, is refused.
  const bad = await page.evaluate(() =>
    fetch("/api/reports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "nope", details: "x" }) }).then((r) => r.status),
  );
  expect(bad).toBe(400);
  // Visitors cannot read reports.
  expect((await page.request.get("/api/admin/reports")).status()).toBe(404);

  // The admin sees it and closes it.
  const admin = await browser.newContext();
  await useClientIp(admin, uniqueIp());
  await signIn(admin.request, ADMIN_EMAIL);
  const adminPage = await admin.newPage();
  await adminPage.goto("/app/admin");
  const item = adminPage.getByTestId("admin-report").filter({ hasText: marker });
  await expect(item).toHaveAttribute("data-handled", "no");
  await expect(item).toContainText("reporter@example.test");
  await item.getByRole("button", { name: "Mark handled" }).click();
  await expect(item).toHaveAttribute("data-handled", "yes");
  await admin.close();

  // "Delete everything from this browser" removes its reports too.
  expect((await context.request.post("/api/browser/delete", { headers: { Origin: BASE_URL }, data: { confirm: "DELETE" } })).status()).toBe(200);
  expect(d1(`SELECT id FROM reports WHERE id = ${sqlString(row!.id)}`)).toEqual([]);
  await context.close();
});

test("a shared page links to a report about itself", async ({ browser }) => {
  const context = await browser.newContext();
  await useClientIp(context, uniqueIp());
  await visitor(context);
  const page = await context.newPage();
  await page.goto("/app/library");
  const saved = await page.evaluate(() =>
    fetch("/api/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "slop-check", title: "To report", content: { target: "pasted", lights: { slop: "green", fontSize: "green", contrast: "green" }, findings: [], notes: [], checked: { elements: 1, textElements: 1, viewport: 800 } } }),
    }).then((r) => r.json()),
  );
  const share = await page.evaluate((id) => fetch(`/api/library/${id}/share`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then((r) => r.json()), saved.id);
  const reader = await (await browser.newContext()).newPage();
  await reader.goto(share.url);
  await reader.getByTestId("report-page").click();
  await expect(reader).toHaveURL(/\/report\?kind=shared-link/);
  await expect(reader.getByLabel("What are you reporting?")).toHaveValue("shared-link");
  await expect(reader.getByLabel("Link (optional)")).toHaveValue(share.url);
  await reader.context().close();
  await context.close();
});
