import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { d1, uniqueIp, useClientIp } from "./support/auth";

// Studio → Accessibility: WCAG 2.2 problems read from a sandboxed copy of a page, in the browser, without AI.
test.describe.configure({ retries: 1, timeout: 120_000 });

const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures/studio", name), "utf8");
const ledgerCount = () => d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger")[0]!.n;
const findingIds = (page: Page) => page.getByTestId("finding").evaluateAll((items) => items.map((item) => item.getAttribute("data-id")).sort());

async function openA11y(page: Page) {
  await page.goto("/app/studio");
  await page.getByRole("tab", { name: "Accessibility" }).click();
}

test("Accessibility Check finds every planted problem on a page address, without AI", async ({ browser }) => {
  const context = await browser.newContext();
  await useClientIp(context, uniqueIp());
  const page = await context.newPage();
  const ledger = ledgerCount();
  await openA11y(page);
  await page.getByRole("textbox", { name: "Page address" }).fill("http://127.0.0.1:8790/studio/a11y-bad");
  await page.getByRole("button", { name: "Run Accessibility Check" }).click();
  await expect(page.getByTestId("shield-report")).toBeVisible({ timeout: 30_000 });
  expect(await findingIds(page)).toEqual([
    "a11y-autoplay",
    "a11y-control-name",
    "a11y-field-label",
    "a11y-frame-title",
    "a11y-heading-skip",
    "a11y-img-alt",
    "a11y-lang",
    "a11y-no-h1",
    "a11y-tabindex",
    "a11y-target-size",
    "a11y-title",
    "a11y-vague-link",
    "a11y-zoom",
  ]);
  const evidence = (id: string) => page.locator(`[data-testid="finding"][data-id="${id}"] [data-testid="finding-evidence"]`);
  // The decorative image (alt="") is not reported; the photo is.
  await expect(evidence("a11y-img-alt")).toContainText("photo.jpg");
  await expect(evidence("a11y-img-alt")).not.toContainText("divider.png");
  // The labelled field (City) is fine; the other two are reported, one only by its placeholder.
  await expect(page.locator('[data-testid="finding"][data-id="a11y-field-label"]')).toContainText("(2)");
  await expect(evidence("a11y-field-label")).toContainText("Your email");
  await expect(evidence("a11y-target-size")).toContainText("18×18 px");
  await expect(evidence("a11y-vague-link")).toContainText("read more");
  await expect(page.getByTestId("shield-report")).toContainText("WCAG 2.2 SC 1.1.1 Non-text Content");
  expect(ledgerCount()).toBe(ledger);
  await context.close();
});

test("a well-made page (pasted HTML) passes", async ({ browser }) => {
  const context = await browser.newContext();
  await useClientIp(context, uniqueIp());
  const page = await context.newPage();
  await openA11y(page);
  await page.getByLabel("Paste HTML").check();
  await page.getByLabel(/HTML \(with its CSS/).fill(fixture("clean.html"));
  await page.getByRole("button", { name: "Run Accessibility Check" }).click();
  await expect(page.getByTestId("shield-report")).toBeVisible({ timeout: 30_000 });
  const ids = await findingIds(page);
  expect(ids).toEqual([]);
  await expect(page.getByTestId("shield-passed")).toContainText("The page's language is set");
  await context.close();
});
