import { expect, test, type Browser } from "@playwright/test";
import { BASE_URL, d1, signIn, sqlString, uniqueEmail, uniqueIp, useClientIp } from "./support/auth";

// Library + share: save real results, share them, check "Unedited · verified" against the stored content.
test.describe.configure({ retries: 1, timeout: 120_000 });

function resetDay() {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM quota_usage");
}
test.beforeEach(() => resetDay());

async function signedIn(browser: Browser, label: string) {
  const email = uniqueEmail(label);
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  await signIn(context.request, email, ip);
  const [user] = d1<{ id: string }>(`SELECT id FROM users WHERE email = ${sqlString(email)}`);
  return { context, page: await context.newPage(), userId: user!.id, email };
}

const post = (page: import("@playwright/test").Page, path: string, body: unknown) =>
  page.evaluate(
    async ([target, data]) => {
      const response = await fetch(target as string, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      return { status: response.status, body: await response.json().catch(() => null) };
    },
    [path, body] as const,
  );

test("a saved Shield report is shared, verified on the public page, flagged when edited in D1, and gone when revoked", async ({ browser }) => {
  const { context, page, userId } = await signedIn(browser, "library-share");
  await page.goto("/app/shield");
  await page.getByLabel("Address of your site").fill("http://127.0.0.1:8790/headers/good");
  await page.getByRole("button", { name: "Check the site" }).click();
  const report = page.getByTestId("shield-report").first();
  await expect(report).toBeVisible({ timeout: 60_000 });
  await report.getByRole("button", { name: "Share" }).click();
  const url = await report.getByTestId("share-url").inputValue();
  expect(url).toMatch(new RegExp(`^${BASE_URL}/s/[A-Za-z0-9_-]{32}$`));
  const [item] = d1<{ id: string; origin: string; kind: string }>(`SELECT id, origin, kind FROM library_items WHERE user_id = ${sqlString(userId)}`);
  expect(item).toMatchObject({ origin: "server", kind: "shield-report" });
  // Only a hash of the link's token is stored.
  expect(d1(`SELECT token_hash FROM shares WHERE item_id = ${sqlString(item!.id)}`)).toHaveLength(1);
  expect(JSON.stringify(d1("SELECT * FROM shares"))).not.toContain(url.split("/s/")[1]!);

  // Opened by someone else, without an account and without JavaScript: the content is in the HTML.
  const stranger = await browser.newContext({ javaScriptEnabled: false });
  const visitor = await stranger.newPage();
  const response = await visitor.goto(url);
  expect(response!.status()).toBe(200);
  expect(response!.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  expect(response!.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex,nofollow");
  await expect(visitor.getByTestId("verified-label")).toHaveText("Unedited · verified");
  await expect(visitor.getByTestId("shared-content")).toContainText("Grade");
  await expect(visitor.getByText("Produced by Nythra's server")).toBeVisible();
  expect(d1<{ views: number }>(`SELECT views FROM shares WHERE item_id = ${sqlString(item!.id)}`)[0]!.views).toBe(1);

  // Someone edits the stored result directly in D1: the label disappears.
  d1(`UPDATE library_items SET content = replace(content, '"score":', '"score":1') WHERE id = ${sqlString(item!.id)}`);
  await visitor.reload();
  await expect(visitor.getByTestId("verified-label")).toHaveCount(0);
  await expect(visitor.getByTestId("unverified-label")).toBeVisible();
  // Rewriting the stored hash as well does not help: the signature no longer matches.
  d1(`UPDATE library_items SET content_hash = 'x' || content_hash WHERE id = ${sqlString(item!.id)}`);
  await visitor.reload();
  await expect(visitor.getByTestId("unverified-label")).toBeVisible();

  // The Library lists it; the owner turns the link off; the link is gone for everyone.
  await page.goto("/app/library");
  const row = page.getByTestId("library-item").filter({ hasText: "Site Check: http://127.0.0.1:8790/headers/good" });
  await expect(row.getByTestId("library-shared")).toContainText("opened 3 times");
  await row.getByRole("button", { name: "Turn off link" }).click();
  await expect(row.getByTestId("library-shared")).toHaveCount(0);
  expect((await visitor.goto(url))!.status()).toBe(404);
  await expect(visitor.getByRole("heading", { name: "This link does not work" })).toBeVisible();
  await stranger.close();
  await context.close();
});

test("browser results are labelled as such, forged or edited results are refused, and the Library holds its limit", async ({ browser }) => {
  const { context, page, userId } = await signedIn(browser, "library-rules");
  // A Slop Check result (computed in the browser) is saved and opened in the Library preview.
  await page.goto("/app/studio");
  await page.getByRole("tab", { name: "Slop Check" }).click();
  await page.getByLabel("Paste HTML").check();
  await page.getByLabel(/HTML \(with its CSS/).fill('<p style="color:#aaaaaa">Faint text</p>');
  await page.getByRole("button", { name: "Run Slop Check" }).click();
  await expect(page.getByTestId("slop-result")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("slop-result").getByRole("button", { name: "Save to Library" }).click();
  await expect(page.getByTestId("slop-result").getByRole("button", { name: "Saved to Library" })).toBeVisible();
  expect(d1<{ origin: string }>(`SELECT origin FROM library_items WHERE user_id = ${sqlString(userId)} AND kind = 'slop-check'`)[0]!.origin).toBe("browser");
  await page.goto("/app/library");
  await page.getByLabel("Workspace").selectOption("studio");
  const item = page.getByTestId("library-item").first();
  await expect(item).toContainText("computed in your browser");
  await item.getByRole("button", { name: "Open" }).click();
  const preview = page.frameLocator('[data-testid="library-preview"]');
  await expect(preview.getByTestId("verified-label")).toBeVisible();
  await expect(preview.getByText("Computed in the owner's browser")).toBeVisible();
  // The search finds it by title, and not by something else.
  await page.getByLabel("Search titles").fill("Slop");
  await expect(page.getByTestId("library-item")).toHaveCount(1);
  await page.getByLabel("Search titles").fill("nothing like this");
  await expect(page.getByTestId("library-item")).toHaveCount(0);

  // Results only the server makes must carry its seal; an edited sealed result is refused.
  const review = { overall: 99, summary: "Perfect", dimensions: [] };
  expect((await post(page, "/api/library", { kind: "design-review", title: "Forged", content: review })).status).toBe(422);
  expect((await post(page, "/api/library", { kind: "design-review", title: "Forged", content: review, seal: { at: Date.now(), sig: "0".repeat(64) } })).status).toBe(422);
  const check = await post(page, "/api/shield/site-check", { url: "http://127.0.0.1:8790/headers/good" });
  expect(check.status).toBe(200);
  const edited = { ...check.body.report, grade: "A", score: 100, findings: [] };
  expect((await post(page, "/api/library", { kind: "shield-report", title: "Edited", content: edited, seal: check.body.seal })).status).toBe(422);
  expect((await post(page, "/api/library", { kind: "shield-report", title: "Real", content: check.body.report, seal: check.body.seal })).status).toBe(201);
  expect((await post(page, "/api/library", { kind: "research-report", taskId: "not-a-task" })).status).toBe(404);
  // Escaped on the share page: no script from saved content runs.
  const xss = await post(page, "/api/library", {
    kind: "file-answer",
    title: '<img src=x onerror="document.title=1">',
    content: { fileName: "<script>document.title='x'</script>", question: "q", title: "t", value: 1, formula: "SUM", rowsUsed: 1, rowsTotal: 1, table: { name: "t", columns: [{ name: "<b>a</b>", type: "text" }], rows: [["<script>x()</script>"]] } },
  });
  expect(xss.status).toBe(201);
  const share = await post(page, `/api/library/${xss.body.id}/share`, {});
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(share.body.url);
  await expect(visitor.getByTestId("shared-content")).toContainText("<script>document.title='x'</script>");
  expect(await visitor.locator("script, img[onerror]").count()).toBe(0);
  await visitor.context().close();

  // 50 results at most: fill up to the limit, then the next save is refused.
  const have = d1<{ n: number }>(`SELECT COUNT(*) AS n FROM library_items WHERE user_id = ${sqlString(userId)}`)[0]!.n;
  d1(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${50 - have})
     INSERT INTO library_items (id, user_id, workspace, kind, title, content, bytes, origin, produced_at, created_at, content_hash, signature)
     SELECT 'fill-' || ${sqlString(userId)} || '-' || i, ${sqlString(userId)}, 'files', 'file-answer', 'Filler ' || i, '{}', 2, 'browser', 0, 0, '', '' FROM n`,
  );
  const full = await post(page, "/api/library", { kind: "shield-report", title: "One more", content: check.body.report, seal: check.body.seal });
  expect(full.status).toBe(409);
  expect(full.body.error).toContain("Library is full (50 results)");
  await context.close();
});

test("guests cannot save; Delete all my data removes saved results and kills their links", async ({ browser }) => {
  const guest = await browser.newContext();
  await useClientIp(guest, uniqueIp());
  const guestPage = await guest.newPage();
  await guestPage.goto("/app/library");
  await expect(guestPage.getByTestId("library-signed-out")).toBeVisible();
  expect((await post(guestPage, "/api/library", { kind: "slop-check", title: "x", content: { target: "x", lights: {}, findings: [] } })).status).toBe(401);
  await guest.close();

  const { context, page, userId } = await signedIn(browser, "library-delete");
  await page.goto("/app/library");
  const saved = await post(page, "/api/library", { kind: "slop-check", title: "Mine", content: { target: "pasted", lights: { slop: "green", fontSize: "green", contrast: "green" }, findings: [], notes: [], checked: { elements: 1, textElements: 1, viewport: 800 } } });
  const share = await post(page, `/api/library/${saved.body.id}/share`, {});
  expect((await fetch(share.body.url)).status).toBe(200);
  const response = await context.request.post("/api/account/delete", { headers: { Origin: BASE_URL }, data: { confirm: "DELETE" } });
  expect(response.ok()).toBe(true);
  expect(d1(`SELECT id FROM library_items WHERE user_id = ${sqlString(userId)}`)).toEqual([]);
  expect(d1(`SELECT item_id FROM shares WHERE user_id = ${sqlString(userId)}`)).toEqual([]);
  expect((await fetch(share.body.url)).status).toBe(404);
  await context.close();
});
