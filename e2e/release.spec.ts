import { expect, test, type Browser } from "@playwright/test";
import { BASE_URL, d1, uniqueIp, useClientIp, visitor } from "./support/auth";

// Release checks on Nythra's own site: its security headers, Shield and Visibility Check against itself,
// and every page working under its Content-Security-Policy.
test.describe.configure({ retries: 1, timeout: 180_000 });
test.beforeEach(() => {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM quota_usage");
});

const PAGES = ["/", "/privacy", "/terms", "/report", "/features", "/features/research-desk", "/features/studio", "/features/quantum-readiness", "/docs", "/docs/quantum-readiness", "/features/trade-lab", "/docs/trade-lab", "/docs/shield", "/status", "/limitations", "/bot", "/token", "/app", "/app/chat", "/app/login", "/app/research", "/app/files", "/app/shield", "/app/quantum", "/app/trade", "/app/visibility", "/app/studio", "/app/library", "/app/recipes", "/docs/recipes", "/app/watchers", "/app/inbox", "/app/tasks", "/app/account"];

async function signedIn(browser: Browser, label: string) {
  void label;
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  await visitor(context, ip);
  const page = await context.newPage();
  await page.goto("/app");
  return { context, page };
}

test("every page sends a strict Content-Security-Policy and runs without breaking it", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (event) => (window as unknown as { __csp: string[] }).__csp.push(`${event.violatedDirective} ${event.blockedURI}`));
  });
  for (const route of PAGES) {
    const response = await page.goto(route, { waitUntil: "load" });
    const headers = response!.headers();
    const csp = headers["content-security-policy"] ?? "";
    const scriptSrc = /script-src ([^;]+)/.exec(csp)?.[1] ?? "";
    expect(scriptSrc, route).toContain("'sha256-");
    expect(scriptSrc, route).not.toContain("'unsafe-inline'");
    expect(csp, route).toContain("frame-ancestors 'none'");
    expect((await response!.headersArray()).filter((header) => header.name.toLowerCase() === "content-security-policy"), `${route}: exactly one policy`).toHaveLength(1);
    expect(headers["x-content-type-options"], route).toBe("nosniff");
    expect(headers["strict-transport-security"], route).toContain("max-age=31536000");
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp), route).toEqual([]);
  }
  // The 3D landing really started under the policy.
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-scene", "on");
  // API responses cannot be framed or sniffed either.
  const api = await page.request.get("/api/health");
  expect(api.headers()["content-security-policy"]).toBe("default-src 'none'; frame-ancestors 'none'");
});

test("Shield Site Check on Nythra itself finds only what HTTPS in production fixes", async ({ browser }) => {
  const { context, page } = await signedIn(browser, "release-shield");
  const result = await page.evaluate(async (url) => {
    const response = await fetch("/api/shield/site-check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) });
    return response.json();
  }, `${BASE_URL}/`);
  const ids = (result.report.findings as { id: string; severity: string }[]).filter((finding) => finding.severity !== "info").map((finding) => finding.id);
  console.log("Shield on Nythra:", result.report.grade, result.report.score, JSON.stringify(result.report.findings.map((f: { id: string; severity: string }) => `${f.id}:${f.severity}`)));
  // The local test server speaks plain HTTP; everything else must already be right.
  expect(ids.filter((id) => !/https|hsts/.test(id))).toEqual([]);
  // Nythra publishes its own security.txt.
  expect(result.report.passed).toContain("security.txt is published with a contact.");
  await context.close();
});

test("security.txt points to the security report form and has not expired", async ({ request }) => {
  const response = await request.get("/.well-known/security.txt");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/plain");
  const body = await response.text();
  expect(body).toContain(`Contact: ${BASE_URL}/report?kind=security`);
  expect(body).toContain(`Canonical: ${BASE_URL}/.well-known/security.txt`);
  expect(body).not.toMatch(/@|mailto:/);
  const expires = Date.parse(/^Expires: (.+)$/m.exec(body)![1]!);
  expect(expires).toBeGreaterThan(Date.now());
  expect(expires).toBeLessThan(Date.now() + 366 * 24 * 60 * 60 * 1000);
  // The contact link opens the form with the security kind chosen.
  const page = await request.get("/report?kind=security");
  expect(page.status()).toBe(200);
});

test("Visibility Check on Nythra itself has no findings", async ({ browser }) => {
  const { context, page } = await signedIn(browser, "release-visibility");
  const result = await page.evaluate(async (url) => {
    const response = await fetch("/api/visibility/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, speed: false }) });
    return response.json();
  }, `${BASE_URL}/`);
  console.log("Visibility on Nythra:", result.report.grade, JSON.stringify(result.report.findings.map((f: { id: string; severity: string }) => `${f.id}:${f.severity}`)));
  expect(result.report.findings.filter((finding: { severity: string }) => finding.severity !== "info")).toEqual([]);
  await context.close();
});
