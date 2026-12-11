import { expect, test } from "@playwright/test";

test("health endpoint reports a live database", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("no-store");

  const body = await response.json();
  expect(body.ok).toBe(true);
  expect(body.database.ok).toBe(true);
  expect(body.database.migrations).toEqual(["0001_init.sql", "0002_auth.sql", "0003_gateway.sql", "0004_chat.sql", "0005_tasks.sql", "0006_research.sql"]);
  // The time comes from the server at request time, not from a constant.
  expect(Math.abs(Date.parse(body.time) - Date.now())).toBeLessThan(60_000);
});

test("unknown API routes answer with a JSON 404", async ({ request }) => {
  const response = await request.get("/api/does-not-exist");
  expect(response.status()).toBe(404);
  expect(await response.json()).toEqual({ error: "Not found" });
});

test("/app shows the live system status", async ({ page, request }) => {
  const health = await (await request.get("/api/health")).json();

  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Nythra is being built" })).toBeVisible();
  await expect(page.getByTestId("status-api")).toHaveText("Connected");
  await expect(page.getByTestId("status-version")).toHaveText(health.version);
  await expect(page.getByTestId("status-db")).toHaveText(/^OK · \d+ ms$/);
  await expect(page.getByTestId("status-migrations")).toContainText("0001_init.sql");

  // "Check again" really asks the server again: the server time moves on.
  const firstTime = await page.getByTestId("status-time").textContent();
  await page.waitForTimeout(1100);
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByTestId("status-time")).not.toHaveText(firstTime ?? "");
  await expect(page.getByTestId("status-api")).toHaveText("Connected");

  // The app is not meant for search results.
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});

test("/app says so when the API is unreachable", async ({ page }) => {
  await page.route("**/api/health", (route) => route.abort());
  await page.goto("/app");
  await expect(page.getByTestId("status-api")).toHaveText("Unreachable");
});
