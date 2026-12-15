import { expect, test } from "@playwright/test";

// Runs twice: without WebGL, and without JavaScript.
test("without the 3D scene the home page shows a short notice, and keeps its copy for crawlers", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-scene", "on");

  const notice = page.getByTestId("scene-notice");
  await expect(notice).toBeVisible();
  await expect(notice.getByText("This browser can't draw the 3D scene")).toBeVisible();
  await expect(notice.getByRole("link", { name: "Start talking" })).toHaveAttribute("href", "/app/chat");
  await expect(notice.getByRole("link", { name: "See the features" })).toHaveAttribute("href", "/features");
  await expect(notice.getByRole("link", { name: "Read the Docs" })).toHaveAttribute("href", /\/docs$/);

  // The landing's copy is still in the page (search engines, AI crawlers, screen readers), just not on screen.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Nythra: Eight workspaces/);
  await expect(page.getByRole("heading", { level: 1 })).not.toBeInViewport();
  for (const name of ["Research Desk", "File Lab", "Watchers", "Shield", "Studio", "Visibility Check", "Quantum Readiness", "Trade Lab"]) {
    await expect(page.getByRole("heading", { name, exact: true })).toBeAttached();
  }
  await expect(page.getByRole("heading", { name: "Nythra is still being built" })).toBeAttached();
  await expect(page.getByTestId("hero-actions")).not.toBeInViewport();
  await expect(page.locator('nav[aria-label="Workspaces"]')).toBeHidden();
  await expect(page.getByTestId("site-footer")).toBeVisible();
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
