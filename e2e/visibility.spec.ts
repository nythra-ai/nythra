import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { parseRobots, robotsAllows } from "../api/src/research/robots";
import { validateLlmsTxt, validateSitemap } from "../api/src/visibility/analyze";
import path from "node:path";
import { d1, signIn, sqlString, uniqueEmail, uniqueIp, useClientIp } from "./support/auth";

// Visibility Check against a site with deliberate problems (:8791), Nythra's own landing (:8788),
// a robots.txt that forbids a page (:8790), and the real PageSpeed Insights API when a key is set.
test.describe.configure({ retries: 1, timeout: 180_000 });

function resetDay() {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM quota_usage");
  d1("DELETE FROM budget_days");
  d1("DELETE FROM settings");
}
test.beforeEach(() => resetDay());
test.afterAll(() => resetDay());

const hasGoogleKey = () => {
  try {
    return /^GOOGLE_API_KEY=\S+/m.test(readFileSync(path.join(__dirname, "../api/.dev.vars"), "utf8")) || Boolean(process.env.GOOGLE_API_KEY);
  } catch {
    return Boolean(process.env.GOOGLE_API_KEY);
  }
};

async function signedIn(browser: Browser, label: string) {
  const email = uniqueEmail(label);
  const ip = uniqueIp();
  const context = await browser.newContext({ acceptDownloads: true });
  await useClientIp(context, ip);
  await signIn(context.request, email, ip);
  const [user] = d1<{ id: string }>(`SELECT id FROM users WHERE email = ${sqlString(email)}`);
  const page = await context.newPage();
  await page.goto("/app/visibility");
  await expect(page.getByRole("heading", { name: "Visibility Check" })).toBeVisible();
  return { context, page, userId: user!.id };
}

async function check(page: Page, url: string, options: { speed?: boolean; full?: boolean } = {}) {
  await page.getByLabel("Page address").fill(url);
  const box = page.getByLabel(/Include speed/);
  if (options.speed) await box.check();
  else await box.uncheck();
  await page.getByRole("button", { name: options.full ? "Full Site Check (with Shield)" : "Visibility Check" }).click();
  await expect(page.getByTestId("shield-report").first()).toBeVisible({ timeout: 120_000 });
}

const findingIds = (page: Page) =>
  page.getByTestId("shield-report").first().getByTestId("finding").evaluateAll((items) => items.map((item) => item.getAttribute("data-id")));
const hits = async (path: string) => ((await (await fetch(`http://127.0.0.1:8790/__hits?path=${encodeURIComponent(path)}`)).json()) as { hits: number }).hits;

test("a page with deliberate problems: the right findings, valid Fix Kit files, and no AI at all", async ({ browser }) => {
  const { context, page, userId } = await signedIn(browser, "visibility-bad");
  await check(page, "http://127.0.0.1:8791/seo/bad");
  expect((await findingIds(page)).sort()).toEqual(
    [
      "title-missing",
      "description-missing",
      "canonical-missing",
      "h1-multiple",
      "heading-skip",
      "img-alt",
      "lang-missing",
      "viewport-missing",
      "robots-no-sitemap",
      "sitemap-missing",
      "og-missing",
      "js-rendering-gap",
      "jsonld-invalid-0",
      "llms-missing",
    ].sort(),
  );
  await expect(page.locator('[data-testid="finding"][data-id="js-rendering-gap"]')).toContainText("empty app mount point (#root)");
  await expect(page.locator('[data-testid="finding"][data-id="img-alt"] [data-testid="finding-evidence"]')).toHaveText("/hero.png");
  // AI crawlers: robots.txt keeps GPTBot out, lets the others in.
  await expect(page.locator('[data-testid="ai-bot"][data-token="GPTBot"]')).toHaveAttribute("data-allowed", "no");
  await expect(page.locator('[data-testid="ai-bot"][data-token="PerplexityBot"]')).toHaveAttribute("data-allowed", "yes");
  await expect(page.getByTestId("schema-item")).toHaveText([/\(invalid JSON\)/]);
  await expect(page.getByTestId("speed-unavailable")).toHaveText("Speed was not requested for this check.");

  // The Fix Kit: the files the findings call for, each valid.
  await expect(page.getByTestId("fix-file")).toHaveCount(4);
  const save = async (name: string) => {
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name }).click()]);
    const file = test.info().outputPath(download.suggestedFilename());
    await download.saveAs(file);
    return file;
  };
  const robots = readFileSync(await save("Download robots.txt"), "utf8");
  const parsedRobots = parseRobots(robots);
  expect(robotsAllows(parsedRobots, "/seo/bad", "googlebot")).toBe(true);
  // The site's own choice to block GPTBot is kept.
  expect(robotsAllows(parsedRobots, "/seo/bad", "gptbot")).toBe(false);
  expect(robots).toContain("Sitemap: http://127.0.0.1:8791/sitemap.xml");
  const sitemap = readFileSync(await save("Download sitemap.xml"), "utf8");
  expect(validateSitemap(sitemap)).toEqual([]);
  const wellFormed = await page.evaluate((xml) => new DOMParser().parseFromString(xml, "application/xml").getElementsByTagName("parsererror").length === 0, sitemap);
  expect(wellFormed).toBe(true);
  expect(validateLlmsTxt(readFileSync(await save("Download llms.txt"), "utf8"))).toEqual([]);
  const meta = readFileSync(await save("Download meta-tags.html"), "utf8");
  expect(meta).toContain('<link rel="canonical" href="http://127.0.0.1:8791/seo/bad">');
  expect(meta).toContain("<!-- Write a title of about 30–60 characters: -->");
  const zip = await save("Download all as ZIP");
  const listing = execFileSync("unzip", ["-l", zip], { encoding: "utf8" });
  for (const name of ["robots.txt", "sitemap.xml", "llms.txt", "meta-tags.html"]) expect(listing).toContain(name);

  // Not a single AI call (or any paid call) for this person.
  expect(d1(`SELECT feature FROM ledger WHERE subject = ${sqlString(`user:${userId}`)}`)).toEqual([]);
  await expect(page.getByTestId("quota-visibilityChecks")).toHaveText("4 of 5");
  await context.close();
});

test("Nythra's own landing page: what is right, and what is honestly still wrong", async ({ browser }) => {
  const { context, page } = await signedIn(browser, "visibility-self");
  await check(page, "http://127.0.0.1:8788/");
  const ids = await findingIds(page);
  const passed = page.getByTestId("shield-passed").first();
  await expect(passed).toContainText("Title: “Nythra");
  await expect(passed).toContainText("Meta description is set.");
  await expect(passed).toContainText("robots.txt allows search engines to crawl this page.");
  await expect(passed).toContainText("Open Graph title, description and image are set.");
  await expect(passed).toContainText("The first HTML already contains the content");
  expect(ids).not.toContain("js-rendering-gap");
  expect(ids).not.toContain("title-missing");
  // Structured data on the landing (WebSite and WebApplication) is valid.
  const schema = await page.getByTestId("schema-item").allInnerTexts();
  expect(schema.some((item) => item.startsWith("WebSite (JSON-LD): valid"))).toBe(true);
  expect(schema.some((item) => item.startsWith("WebApplication (JSON-LD): valid"))).toBe(true);
  // What is honestly still wrong: SITE_URL is not set yet (CLAUDE.md: it must be before deploying),
  // so the canonical and the sitemap point to localhost.
  expect([...ids].sort()).toEqual(["canonical-other-host", "sitemap-missing"]);
  await expect(page.locator('[data-testid="finding"][data-id="sitemap-missing"] [data-testid="finding-evidence"]')).toHaveText(
    "http://localhost:3210/sitemap.xml could not be read (no answer, or not a public address).",
  );
  await expect(page.locator('[data-testid="finding"][data-id="canonical-other-host"] [data-testid="finding-evidence"]')).toContainText("localhost:3210");
  await context.close();
});

test("a page robots.txt forbids is not read", async ({ browser }) => {
  const { context, page, userId } = await signedIn(browser, "visibility-robots");
  const privatePath = `/private/seo-${Date.now()}`;
  await page.getByLabel("Page address").fill(`http://127.0.0.1:8790${privatePath}`);
  await page.getByLabel(/Include speed/).uncheck();
  await page.getByRole("button", { name: "Visibility Check" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This site's robots.txt asks bots not to read this page, so Nythra did not check it." })).toBeVisible();
  expect(await hits(privatePath)).toBe(0);
  expect(d1(`SELECT count FROM quota_usage WHERE subject = ${sqlString(`user:${userId}`)} AND kind = 'visibilityChecks'`)[0]?.count ?? 0).toBe(0);
  await context.close();
});

test("a Full Site Check reads the page once and gives both reports", async ({ browser }) => {
  const { context, page } = await signedIn(browser, "visibility-full");
  const before = await hits(":8791/seo/bad");
  await check(page, "http://127.0.0.1:8791/seo/bad", { full: true });
  await expect(page.getByRole("region", { name: "Visibility Check report" })).toBeVisible();
  const security = page.getByRole("region", { name: "Site Check report" });
  await expect(security).toBeVisible();
  await expect(security.locator('[data-testid="finding"][data-id="no-https"]')).toHaveCount(1);
  expect((await hits(":8791/seo/bad")) - before).toBe(1);
  await expect(page.getByTestId("quota-visibilityChecks")).toHaveText("4 of 5");
  await expect(page.getByTestId("quota-shieldChecks")).toHaveText("4 of 5");
  await context.close();
});

test("Speed shows real PageSpeed Insights data", async ({ browser }) => {
  test.skip(!hasGoogleKey(), "GOOGLE_API_KEY is not set");
  const { context, page } = await signedIn(browser, "visibility-speed");
  await check(page, "https://example.com/", { speed: true });
  await expect(page.getByTestId("speed-score")).toContainText(/Performance score: \d+\/100/, { timeout: 120_000 });
  await expect(page.getByTestId("speed").locator("li").first()).toContainText(/Largest Contentful Paint|First Contentful Paint/);
  await expect(page.getByTestId("speed-field").or(page.getByTestId("speed-no-field"))).toBeVisible();
  await context.close();
});

test("site checks need an account", async ({ browser }) => {
  const guest = await browser.newContext();
  await useClientIp(guest, uniqueIp());
  const guestPage = await guest.newPage();
  await guestPage.goto("/app/visibility");
  await expect(guestPage.getByTestId("visibility-sign-in")).toBeVisible();
  const status = await guestPage.evaluate(() =>
    fetch("/api/visibility/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: "https://example.com" }) }).then((response) => response.status),
  );
  expect(status).toBe(403);
  await guest.close();
});
