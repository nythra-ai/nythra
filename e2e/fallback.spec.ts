import { expect, test } from "@playwright/test";

// Runs twice: without WebGL, and without JavaScript. Either way the page must stay readable.
test("the plain layout shows every section as text", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-scene", "on");

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const name of ["Research Desk", "File Lab", "Watchers", "Shield", "Studio", "Visibility Check"]) {
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "From a question to finished work" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your work stays yours" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nythra is still being built" })).toBeVisible();

  // The carousel menu has no job without the scene.
  await expect(page.locator('nav[aria-label="Workspaces"]')).toBeHidden();
});
