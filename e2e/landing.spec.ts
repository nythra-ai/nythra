import { expect, test } from "@playwright/test";

const progress = (page: import("@playwright/test").Page) =>
  page.evaluate(() => window.scrollY / window.innerHeight);

test.beforeEach(async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
});

test("the 3D scene runs without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await expect(page.locator("html")).toHaveAttribute("data-scene", "on");
  await expect(page.locator("canvas")).toHaveCount(1);
  // The notice for browsers without the scene never shows over it.
  await expect(page.getByTestId("scene-notice")).toBeHidden();
  await page.waitForTimeout(2000);
  expect(errors).toEqual([]);
});

test("the workspace menu turns the carousel to the chosen card", async ({ page }) => {
  await page.evaluate(() => window.scrollTo(0, window.innerHeight * 3.0));
  const current = page.locator('nav[aria-label="Workspaces"] [aria-current="true"]');
  await expect(current).toHaveText(/Research Desk/);
  await page.getByRole("button", { name: "Shield" }).click();
  await expect(current).toHaveText(/Shield/, { timeout: 8000 });
});

test("the hero has real buttons under its copy, and they leave with it", async ({ page }) => {
  const actions = page.getByTestId("hero-actions");
  // Not there before the words have decoded.
  await expect(actions).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, window.innerHeight * 1.95));
  await expect(actions).toBeVisible({ timeout: 8000 });
  await expect(actions.getByRole("link", { name: "Start talking" })).toHaveAttribute("href", "/app/chat");
  // Under the drawn copy, in the left column.
  const box = (await actions.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeLessThan(viewport.width * 0.2);
  expect(box.y).toBeGreaterThan(viewport.height * 0.45);
  expect(box.y + box.height).toBeLessThan(viewport.height);
  // "See the features" glides to the carousel.
  await actions.getByRole("link", { name: /features/ }).click();
  await expect.poll(() => progress(page), { timeout: 10_000 }).toBeGreaterThan(2.9);
  await expect(actions).toBeHidden();
});

test("Open app in the header opens the app", async ({ page }) => {
  await page.waitForTimeout(1500);
  await page.getByRole("link", { name: "Open app" }).click();
  await expect(page).toHaveURL(/\/app\/chat$/);
});

test("the closing links to the app, Status and Limitations, and Back to the top returns", async ({ page }) => {
  await page.waitForTimeout(1500);
  // The closing scene (the footer follows it, further down).
  await page.evaluate(() => window.scrollTo(0, window.innerHeight * 14.4));
  await expect(page.getByRole("heading", { name: "Nythra is still being built" })).toBeInViewport({ timeout: 8000 });
  expect(await progress(page)).toBeGreaterThan(12);
  const closing = page.locator('section[aria-labelledby="closing-title"]');
  await expect(closing.getByRole("link", { name: "Start talking" })).toHaveAttribute("href", "/app/chat");
  await expect(closing.getByRole("link", { name: "Status" })).toHaveAttribute("href", "/status");
  await expect(closing.getByRole("link", { name: "All limitations" })).toHaveAttribute("href", "/limitations");

  await page.getByRole("button", { name: "Back to the top" }).click();
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 8000 }).toBe(0);
});
