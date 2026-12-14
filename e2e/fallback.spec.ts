import { expect, test } from "@playwright/test";

// Runs twice: without WebGL, and without JavaScript. Either way the page must stay readable.
test("the plain layout shows every section as text", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-scene", "on");

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // The hero's buttons are plain links under its text.
  await expect(page.getByTestId("hero-actions").getByRole("link", { name: "Start talking" })).toBeVisible();
  for (const name of ["Research Desk", "File Lab", "Watchers", "Shield", "Studio", "Visibility Check", "Quantum Readiness", "Trade Lab"]) {
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "From a question to finished work" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your work stays yours" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nythra is still being built" })).toBeVisible();

  // The carousel menu has no job without the scene.
  await expect(page.locator('nav[aria-label="Workspaces"]')).toBeHidden();
});

test("feature pages show a static card instead of the 3D one, and stay readable", async ({ page }) => {
  await page.goto("/features/shield");
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Shield" })).toBeVisible();
  await expect(page.getByText("Passive security checks for what you build")).toBeVisible();
  await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Try Shield" })).toHaveAttribute("href", "#try");
  await expect(page.getByRole("heading", { name: "Try it here" })).toBeVisible();
  await page.goto("/docs/shield");
  await expect(page.getByRole("heading", { level: 1, name: "Shield" })).toBeVisible();
});
