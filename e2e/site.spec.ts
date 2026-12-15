import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// The public site around the 3D landing: header, clickable workspace cards, feature pages and docs.
const WORKSPACES = [
  { slug: "research-desk", name: "Research Desk", app: "/app/research" },
  { slug: "file-lab", name: "File Lab", app: "/app/files" },
  { slug: "watchers", name: "Watchers", app: "/app/watchers" },
  { slug: "shield", name: "Shield", app: "/app/shield" },
  { slug: "studio", name: "Studio", app: "/app/studio" },
  { slug: "visibility-check", name: "Visibility Check", app: "/app/visibility" },
  { slug: "quantum-readiness", name: "Quantum Readiness", app: "/app/quantum" },
  { slug: "trade-lab", name: "Trade Lab", app: "/app/trade" },
];

/** The clickable area over the card that faces the camera (it moves with the card, so click by position). */
async function clickFrontCard(page: Page) {
  const front = page.locator('[data-testid="card-link"][data-front="true"]');
  await expect(front).toBeVisible({ timeout: 8000 });
  const box = (await front.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test("the header has the logo home, Features, Docs and Open app", async ({ page }) => {
  await page.goto("/");
  const header = page.getByRole("banner");
  await expect(header.getByRole("link", { name: "Nythra home" })).toHaveAttribute("href", "/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Features" })).toHaveAttribute("href", "#features");
  await expect(nav.getByRole("link", { name: "Docs" })).toHaveAttribute("href", "/docs");
  await expect(nav.getByRole("link", { name: "How it works" })).toHaveAttribute("href", "#how-it-works");
  await expect(nav.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "#privacy");
  await expect(nav.getByRole("link", { name: "Status" })).toHaveAttribute("href", "/status");
  await expect(nav.getByRole("link", { name: "Limits" })).toHaveAttribute("href", "/limitations");
  await expect(header.getByRole("link", { name: "Open app" })).toHaveAttribute("href", "/app/chat");
  await nav.getByRole("link", { name: "Docs" }).click();
  await expect(page).toHaveURL(/\/docs$/);
  await expect(page.getByRole("heading", { level: 1, name: "Getting started" })).toBeVisible();
  await page.getByRole("link", { name: "Nythra home" }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:8788\/$/);
});

test("the card in front opens its workspace page; a card to the side turns to the front first", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.locator("html")).toHaveAttribute("data-scene", "on");
  // Second card (File Lab) in front: cards are 3/7 of a screen apart from p 3.0 (CARD_STEP in stage.ts).
  await page.evaluate(() => window.scrollTo(0, window.innerHeight * 3.48));
  const front = page.locator('[data-testid="card-link"][data-front="true"]');
  await expect(front).toHaveAttribute("data-slug", "file-lab", { timeout: 8000 });
  await expect(page.getByTestId("explore-current")).toHaveAttribute("href", "/features/file-lab");

  // A card to the side is clicked: the carousel turns to it, and nothing navigates.
  const side = page.locator('[data-testid="card-link"][data-slug="research-desk"]');
  await expect(side).toHaveAttribute("data-front", "false");
  const box = (await side.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.15, box.y + box.height / 2);
  await expect(front).toHaveAttribute("data-slug", "research-desk", { timeout: 8000 });
  expect(new URL(page.url()).pathname).toBe("/");

  await page.waitForTimeout(800);
  await clickFrontCard(page);
  await expect(page).toHaveURL(/\/features\/research-desk$/);
  await expect(page.getByRole("heading", { level: 1, name: "Research Desk" })).toBeVisible();
});

test("the header links glide to their scenes", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "How it works" }).click();
  await expect(page.getByRole("heading", { name: "From a question to finished work" })).toBeInViewport({ timeout: 8000 });
  await nav.getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByRole("heading", { name: "Your work stays yours" })).toBeInViewport({ timeout: 8000 });
});

test("the workspace menu links to the page of the card in front", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.evaluate(() => window.scrollTo(0, window.innerHeight * 3.02));
  await page.getByRole("button", { name: "Shield" }).click();
  await expect(page.getByTestId("explore-current")).toHaveText("Explore Shield →", { timeout: 8000 });
  await page.getByTestId("explore-current").click();
  await expect(page).toHaveURL(/\/features\/shield$/);
});

test("every workspace page: 3D card, real screenshots, a way into the app and the docs", async ({ page }) => {
  for (const ws of WORKSPACES) {
    await page.goto(`/features/${ws.slug}`, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: ws.name })).toBeVisible();
    await expect(page.getByTestId("feature-canvas").locator("canvas")).toHaveCount(1);
    // The workspace runs right on its page: "Try" goes to it, and the full app is a link further down.
    await expect(page.getByTestId("feature-try")).toHaveAttribute("href", "#try");
    await expect(page.getByTestId("feature-tool")).toBeVisible();
    await expect(page.getByRole("link", { name: "Open the full app" })).toHaveAttribute("href", ws.app);
    await expect(page.getByRole("link", { name: "Read the docs" }).first()).toHaveAttribute("href", `/docs/${ws.slug}`);
    const images = page.locator("figure img");
    expect(await images.count(), ws.slug).toBeGreaterThan(0);
    for (const image of await images.all()) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), { message: ws.slug }).toBe(true);
    }
  }
  // The index lists all eight.
  await page.goto("/features");
  await expect(page.locator('a[href^="/features/"]').filter({ has: page.locator("span") })).toHaveCount(WORKSPACES.length);
});

test("the docs: every page in the sidebar opens, with previous and next links", async ({ page }) => {
  await page.goto("/docs");
  const sidebar = page.getByRole("navigation", { name: "Docs" });
  const links = await sidebar.getByRole("link").evaluateAll((items) => items.map((item) => [item.getAttribute("href"), item.textContent]));
  expect(links).toHaveLength(13);
  for (const [href, title] of links) {
    await page.goto(href!);
    await expect(page.getByRole("heading", { level: 1, name: title! })).toBeVisible();
    await expect(sidebar.locator('[aria-current="page"]')).toHaveText(title!);
  }
  await page.goto("/docs/watchers");
  await page.getByRole("navigation", { name: "Previous and next" }).getByRole("link", { name: "Shield →" }).click();
  await expect(page).toHaveURL(/\/docs\/shield$/);
  // Numbers in the docs come from the same limits the app enforces.
  const limits = readFileSync(path.join(__dirname, "../shared/src/limits.ts"), "utf8");
  // The per-browser number (the "user" block), not the per-network one.
  const research = /user: \{[\s\S]*?researchPerDay: (\d+)/.exec(limits)![1];
  await page.goto("/docs/research-desk");
  await expect(page.getByText(`${research} research runs a day.`)).toBeVisible();
});

test("the sitemap and llms.txt list the workspace pages and the docs", async ({ request }) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  for (const ws of WORKSPACES) expect(sitemap).toContain(`/features/${ws.slug}</loc>`);
  expect(sitemap).toContain("/docs/your-data</loc>");
  const llms = await (await request.get("/llms.txt")).text();
  expect(llms).toContain("/features/research-desk");
  expect(llms).toContain("/docs/library-and-sharing");
});

test("the footer: every link opens a real page", async ({ page, request }) => {
  await page.goto("/privacy");
  const footer = page.getByTestId("site-footer");
  for (const title of ["Product", "Resources", "Legal"]) await expect(footer.getByRole("navigation", { name: title })).toBeVisible();
  const hrefs = await footer.getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
  expect(hrefs).toEqual(expect.arrayContaining(["/privacy", "/terms", "/report", "/docs", "/limitations", "/status", "/bot", "/llms.txt", "/app/chat"]));
  for (const href of hrefs.filter((item) => item.startsWith("/") && !item.includes("#"))) {
    expect((await request.get(href)).status(), href).toBe(200);
  }
  // The public source code; no social links until real accounts exist.
  await expect(footer.getByRole("link", { name: "GitHub" })).toHaveAttribute("href", "https://github.com/nythra-ai/nythra");
  expect(hrefs.some((href) => /twitter|x\.com/.test(href))).toBe(false);
  // The landing ends with the same footer, under its last scene.
  await page.goto("/");
  await expect(page.getByTestId("site-footer").getByRole("link", { name: "Report a problem" })).toHaveAttribute("href", "/report");
});

test("Privacy and Terms describe the real data rules", async ({ page }) => {
  const limits = readFileSync(path.join(__dirname, "../shared/src/limits.ts"), "utf8");
  const inactive = /inactiveDays: (\d+)/.exec(limits)![1];
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
  await expect(page.getByText("__Host-nythra_guest")).toBeVisible();
  await expect(page.getByText(`has not visited for ${inactive} days`)).toBeVisible();
  await page.goto("/terms");
  await expect(page.getByRole("heading", { level: 1, name: "Terms" })).toBeVisible();
  await expect(page.getByText("Shield is defensive and passive")).toBeVisible();
});
