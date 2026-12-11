import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { d1, hasProviderKey, signIn, sqlString, uniqueEmail, uniqueIp, useClientIp } from "./support/auth";

// Studio: Slop Check (no AI) on pages with known problems and on a clean page, and Design Review with the
// real model on two real screenshots of very different quality.
test.describe.configure({ retries: 1, timeout: 180_000 });

function resetDay() {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM quota_usage");
  d1("DELETE FROM budget_days");
  d1("DELETE FROM settings");
}
test.beforeEach(() => resetDay());
test.afterAll(() => resetDay());

const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures/studio", name), "utf8");
const hits = async (target: string) => ((await (await fetch(`http://127.0.0.1:8790/__hits?path=${encodeURIComponent(target)}`)).json()) as { hits: number }).hits;
const ledgerCount = () => d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger")[0]!.n;

// WCAG 2.x contrast, written independently of the app's code.
function ratio(foreground: number[], background: number[]) {
  const lum = (rgb: number[]) => {
    const [r, g, b] = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [a, b] = [lum(foreground), lum(background)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
const hex = (value: string) => [1, 3, 5].map((index) => parseInt(value.slice(index, index + 2), 16));

async function openSlop(page: Page) {
  await page.goto("/app/studio");
  await expect(page.getByRole("heading", { name: "Studio", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Slop Check" }).click();
}

async function findings(page: Page) {
  return page.getByTestId("slop-finding").evaluateAll((items) =>
    items.map((item) => ({ rule: item.closest("[data-rule]")!.getAttribute("data-rule")!, light: item.getAttribute("data-light")!, detail: item.getAttribute("data-detail")! })),
  );
}

test("Slop Check finds every planted problem with the right values, and uses no AI", async ({ browser }) => {
  const context = await browser.newContext();
  await useClientIp(context, uniqueIp());
  const page = await context.newPage();
  const ledgerBefore = ledgerCount();
  const hitsBefore = await hits("/studio/sloppy");
  await openSlop(page);
  await page.getByRole("textbox", { name: "Page address" }).fill("http://127.0.0.1:8790/studio/sloppy");
  await page.getByRole("button", { name: "Run Slop Check" }).click();
  await expect(page.getByTestId("slop-result")).toBeVisible({ timeout: 30_000 });
  expect(await hits("/studio/sloppy")).toBe(hitsBefore + 1);

  const found = await findings(page);
  const count = (rule: string) => found.filter((item) => item.rule === rule).length;
  expect(count("purple-gradient")).toBe(1);
  expect(found.find((item) => item.rule === "purple-gradient")!.detail).toContain("#7c3aed");
  expect(count("gradient-text")).toBe(1);
  expect(count("glow")).toBe(1);
  expect(found.find((item) => item.rule === "glow")!.detail).toContain("blur 24px");
  expect(count("emoji-icon")).toBe(3);
  expect(count("left-border-card")).toBe(3);
  expect(found.find((item) => item.rule === "left-border-card")!.detail).toBe("border-left: 4px solid #8b5cf6");
  expect(count("eyebrow-labels")).toBe(2);
  // Three of a template habit turn the light red.
  for (const rule of ["emoji-icon", "left-border-card"]) expect(found.filter((item) => item.rule === rule).every((item) => item.light === "red")).toBe(true);

  // Font sizes: 11px is red, 12px (the eyebrows, listed once for the same selector) and 13px are yellow; nothing else is small.
  const sizes = found.filter((item) => item.rule === "small-text").map((item) => `${item.detail}:${item.light}`).sort();
  expect(sizes).toEqual(["font-size: 11px:red", "font-size: 12px:yellow", "font-size: 13px:yellow"]);

  // Contrast: exactly the six planted pairs, with ratios matching an independent WCAG calculation.
  const expected = [
    { fg: "#ffffff", bg: "#a855f7", rgb: hex("#ffffff"), back: hex("#a855f7"), needs: 4.5 }, // the button: its own background, not the gradient behind it
    { fg: "#aaaaaa", bg: "#ffffff", rgb: hex("#aaaaaa"), back: hex("#ffffff"), needs: 4.5 },
    { fg: "#777777", bg: "#ffffff", rgb: hex("#777777"), back: hex("#ffffff"), needs: 4.5 },
    { fg: "#999999", bg: "#ffffff", rgb: hex("#999999"), back: hex("#ffffff"), needs: 3 }, // 28px: large text
    { fg: "#b3b3b3", bg: "#ffffff", rgb: [178.5, 178.5, 178.5], back: hex("#ffffff"), needs: 4.5 }, // black at 30% over white
    { fg: "#6b5b95", bg: "#1e1533", rgb: hex("#6b5b95"), back: hex("#1e1533"), needs: 4.5 },
  ];
  const contrast = found.filter((item) => item.rule === "contrast");
  expect(contrast).toHaveLength(expected.length);
  for (const pair of expected) {
    const value = ratio(pair.rgb, pair.back);
    const finding = contrast.find((item) => item.detail.startsWith(`${pair.fg} on ${pair.bg} = `));
    expect(finding, `${pair.fg} on ${pair.bg}`).toBeTruthy();
    expect(finding!.detail).toContain(`= ${value.toFixed(2)}:1 (needs ${pair.needs}:1`);
    expect(finding!.light).toBe(value < 3 ? "red" : "yellow");
  }
  for (const key of ["slop", "fontSize", "contrast"]) await expect(page.getByTestId(`light-${key}`)).toHaveAttribute("data-light", "red");
  // White text on the gradient cannot be measured exactly, and the page says so.
  await expect(page.getByTestId("slop-result")).toContainText("sit on an image or gradient");

  // No AI was asked: nothing new in the cost ledger.
  expect(ledgerCount()).toBe(ledgerBefore);

  // "Ask Nythra how to fix this" opens chat with the findings attached.
  await page.getByRole("button", { name: "Ask Nythra how to fix this" }).click();
  await expect(page).toHaveURL(/\/app\/chat\?attach=1/);
  await expect(page.getByTestId("pending-attachment")).toContainText("Attached from Studio: Slop Check: http://127.0.0.1:8790/studio/sloppy");
  await context.close();
});

test("a clean page (pasted HTML) gets no findings; robots.txt is respected for addresses", async ({ browser }) => {
  const context = await browser.newContext();
  await useClientIp(context, uniqueIp());
  const page = await context.newPage();
  await openSlop(page);
  await page.getByLabel("Paste HTML").check();
  await page.getByLabel(/HTML \(with its CSS/).fill(fixture("clean.html"));
  await page.getByRole("button", { name: "Run Slop Check" }).click();
  await expect(page.getByTestId("slop-result")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("slop-clean")).toBeVisible();
  expect(await findings(page)).toEqual([]);
  for (const key of ["slop", "fontSize", "contrast"]) await expect(page.getByTestId(`light-${key}`)).toHaveAttribute("data-light", "green");

  // Scripts in pasted HTML never run (they are removed, and the frame is sandboxed).
  await page.getByLabel(/HTML \(with its CSS/).fill(`<p id="x">ok</p><script>document.title = "ran"; parent.document.title = "ran";</script><img src="x" onerror="parent.document.title='ran'">`);
  await page.getByRole("button", { name: "Run Slop Check" }).click();
  await expect(page.getByTestId("slop-result")).toBeVisible({ timeout: 30_000 });
  expect(await page.title()).not.toBe("ran");
  expect(await page.frameLocator('[data-testid="slop-frame"]').locator("script").count()).toBe(0);

  // A page robots.txt forbids is never requested.
  await page.getByLabel("A page address").check();
  await page.getByRole("textbox", { name: "Page address" }).fill("http://127.0.0.1:8790/private/studio");
  await page.getByRole("button", { name: "Run Slop Check" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "robots.txt asks bots not to read this page" })).toBeVisible();
  expect(await hits("/private/studio")).toBe(0);
  await context.close();
});

test("Design Review needs an account; guests are refused without any AI call", async ({ browser }) => {
  const context = await browser.newContext();
  await useClientIp(context, uniqueIp());
  const page = await context.newPage();
  await page.goto("/app/studio");
  await expect(page.getByTestId("studio-sign-in")).toBeVisible();
  const ledgerBefore = ledgerCount();
  const png = readFileSync(path.join(__dirname, "../web/src/app/opengraph-image.png")).toString("base64");
  const status = await page.evaluate(
    (image) => fetch("/api/studio/review", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image }) }).then((response) => response.status),
    `data:image/png;base64,${png}`,
  );
  expect(status).toBe(403);
  // A file that only claims to be a PNG is refused before anything else.
  const fake = await page.evaluate(() =>
    fetch("/api/studio/review", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: `data:image/png;base64,${btoa("<svg>not an image</svg>")}` }) }).then((response) => response.status),
  );
  expect(fake).toBe(400);
  expect(ledgerCount()).toBe(ledgerBefore);
  await context.close();
});

async function signedIn(browser: Browser, label: string) {
  const email = uniqueEmail(label);
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  await signIn(context.request, email, ip);
  const [user] = d1<{ id: string }>(`SELECT id FROM users WHERE email = ${sqlString(email)}`);
  const page = await context.newPage();
  await page.goto("/app/studio");
  await expect(page.getByLabel("Screenshot (PNG or JPEG)")).toBeVisible();
  return { context, page, userId: user!.id };
}

async function review(page: Page, file: { name: string; mimeType: string; buffer: Buffer }, note: string) {
  await page.getByLabel("Screenshot (PNG or JPEG)").setInputFiles(file);
  await expect(page.getByTestId("review-image-info")).toBeVisible();
  await page.getByLabel("What is it for? (optional)").fill(note);
  await page.getByRole("button", { name: "Review the design" }).click();
  await expect(page.getByTestId("review")).toBeVisible({ timeout: 120_000 });
  const overall = Number((await page.getByTestId("review-overall").textContent())!.replace("/100", ""));
  const scores = await page.getByTestId("review-dimension").evaluateAll((items) => items.map((item) => ({ id: item.getAttribute("data-id")!, score: Number(item.getAttribute("data-score")) })));
  return { overall, scores };
}

test("Design Review with the real model: a strong and a poor screenshot score sensibly, the radar shows, the quota holds", async ({ browser }) => {
  test.skip(!hasProviderKey("OPENROUTER_API_KEY"), "An OpenRouter key is needed");
  const { context, page, userId } = await signedIn(browser, "studio-review");

  // 1. Nythra's own landing hero.
  const landing = await review(page, { name: "nythra-hero.png", mimeType: "image/png", buffer: readFileSync(path.join(__dirname, "../web/src/app/opengraph-image.png")) }, "The hero of a landing page for an AI agent web app");
  expect(landing.scores.map((item) => item.id)).toEqual(["concept", "hierarchy", "typography", "color", "usability", "craft"]);
  // The overall score is the weighted average computed by code.
  const weights: Record<string, number> = { concept: 30, hierarchy: 20, typography: 15, color: 15, usability: 10, craft: 10 };
  expect(landing.overall).toBe(Math.round(landing.scores.reduce((sum, item) => sum + item.score * weights[item.id]!, 0) / 10));
  await expect(page.getByTestId("radar-shape")).toBeVisible();
  expect((await page.getByTestId("radar-shape").getAttribute("points"))!.split(" ")).toHaveLength(6);
  await expect(page.getByTestId("review-fix").or(page.getByTestId("review-keep")).first()).toBeVisible();

  // 2. A deliberately poor page, screenshotted for real.
  const shotPage = await context.newPage();
  await shotPage.setViewportSize({ width: 1200, height: 700 });
  await shotPage.goto("http://127.0.0.1:8790/studio/poor");
  const shot = await shotPage.screenshot();
  await shotPage.close();
  const poor = await review(page, { name: "deals.png", mimeType: "image/png", buffer: shot }, "The home page of an online shop");
  expect(poor.overall).toBeLessThan(landing.overall - 10);
  expect(poor.scores.find((item) => item.id === "typography")!.score).toBeLessThan(landing.scores.find((item) => item.id === "typography")!.score);
  await expect(page.getByTestId("review-fix").locator("li").first()).toBeVisible();

  // Real model calls went through the gateway, one per review.
  expect(d1(`SELECT feature FROM ledger WHERE subject = ${sqlString(`user:${userId}`)} AND feature = 'studio.review'`)).toHaveLength(2);
  expect(d1<{ count: number }>(`SELECT count FROM quota_usage WHERE subject = ${sqlString(`user:${userId}`)} AND kind = 'designReviews'`)[0]!.count).toBe(2);

  // 3. The daily quota: at 5 used, the next review is refused and no model is called.
  d1(`UPDATE quota_usage SET count = 5 WHERE subject = ${sqlString(`user:${userId}`)} AND kind = 'designReviews'`);
  await page.getByRole("button", { name: "Review the design" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "You have used all 5 design reviews for today." })).toBeVisible();
  expect(d1(`SELECT feature FROM ledger WHERE subject = ${sqlString(`user:${userId}`)}`)).toHaveLength(2);
  await context.close();
});
