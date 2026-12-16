import { expect, test, type Page } from "@playwright/test";

// WebGL drawn in software (no GPU) is far too slow for the 3D scenes: it froze the page. Runs in
// Chrome with SwiftShader, as PageSpeed Insights and machines without a usable GPU do.

/** Hides the software renderer's name, so the head check lets the scene start and the frame-rate guard must stop it. */
async function maskRenderer(page: Page) {
  await page.addInitScript(() => {
    for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
      const original = proto.getParameter;
      proto.getParameter = function (this: WebGLRenderingContext, name: number) {
        const value = original.call(this, name);
        return typeof value === "string" && /swiftshader/i.test(value) ? "Test GPU" : value;
      };
    }
  });
}

test("the home page recognises software WebGL and shows the notice without starting 3D", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-scene", "software");
  await expect(page.getByTestId("scene-notice")).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(0);
});

test("a feature page recognises software WebGL and shows its static card", async ({ page }) => {
  await page.goto("/features/shield");
  await expect(page.locator("html")).toHaveAttribute("data-scene", "software");
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Shield" })).toBeVisible();
});

test("when the scene starts anyway and can't keep up, it stops and the notice shows", async ({ page }) => {
  await maskRenderer(page);
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-scene", "on");
  await expect(page.locator("html")).toHaveAttribute("data-scene", "slow", { timeout: 45_000 });
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByTestId("scene-notice")).toBeVisible();
});

test("a feature page's 3D card stops the same way on a slow machine and the static card shows", async ({ page }) => {
  await maskRenderer(page);
  // The light feature card keeps up in software on a fast computer, so hold every frame back
  // (about 6 frames a second), as on a slow machine drawing WebGL without a GPU.
  await page.addInitScript(() => {
    const next = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => window.setTimeout(() => next(callback), 150);
  });
  await page.goto("/features/shield");
  await expect(page.locator("html")).toHaveAttribute("data-scene", "slow", { timeout: 45_000 });
  await expect(page.locator("canvas")).toHaveCount(0);
});
