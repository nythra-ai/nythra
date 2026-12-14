import { expect, test, type Browser, type Page } from "@playwright/test";
import { d1, ownerOf, sqlString, uniqueIp, useClientIp, visitor } from "./support/auth";

// Linking two browsers with a one-time code: both end up with one id and the same data.
test.describe.configure({ retries: 1, timeout: 120_000 });

function reset() {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM browser_link_codes");
}
test.beforeEach(() => reset());
test.afterAll(() => reset());

async function browserWith(browser: Browser) {
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  await visitor(context, ip);
  const page = await context.newPage();
  await page.goto("/app/account");
  return { context, page };
}

async function save(page: Page, title: string) {
  const response = await page.evaluate(async (title) => {
    const result = await fetch("/api/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "slop-check", title, content: { target: "pasted", lights: { slop: "green", fontSize: "green", contrast: "green" }, findings: [], notes: [], checked: { elements: 1, textElements: 1, viewport: 800 } } }),
    });
    return result.status;
  }, title);
  expect(response).toBe(201);
}

const titles = (page: Page) =>
  page.evaluate(async () => ((await (await fetch("/api/library")).json()) as { items: { title: string }[] }).items.map((item) => item.title).sort());

test("a code from one browser links another: one id, shared data, nothing lost", async ({ browser }) => {
  const laptop = await browserWith(browser);
  const phone = await browserWith(browser);
  await save(laptop.page, "From the laptop");
  await save(phone.page, "From the phone");
  const laptopOwner = await ownerOf(laptop.context);
  expect(await ownerOf(phone.context)).not.toBe(laptopOwner);

  await laptop.page.getByRole("button", { name: "Get a link code" }).click();
  const shown = await laptop.page.getByTestId("link-code").locator("strong").textContent();
  expect(shown).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  // Only a keyed hash of the code is stored, never the code itself.
  const stored = d1<{ code_hash: string; cookie: string }>(`SELECT code_hash, cookie FROM browser_link_codes WHERE owner = ${sqlString(laptopOwner)}`)[0]!;
  expect(stored.code_hash).not.toContain(shown!.replace("-", ""));

  // Typed loosely on the phone.
  await phone.page.getByLabel("Have a code from another browser?").fill(shown!.toLowerCase().replace("-", " "));
  await phone.page.getByRole("button", { name: "Link this browser" }).click();
  await expect(phone.page.getByTestId("browser-linked")).toBeVisible();

  expect(await ownerOf(phone.context)).toBe(laptopOwner);
  expect(await titles(phone.page)).toEqual(["From the laptop", "From the phone"]);
  expect(await titles(laptop.page)).toEqual(["From the laptop", "From the phone"]);

  // The code worked once.
  const third = await browserWith(browser);
  await third.page.getByLabel("Have a code from another browser?").fill(shown!);
  await third.page.getByRole("button", { name: "Link this browser" }).click();
  await expect(third.page.locator('p[role="alert"]')).toContainText("not valid, or it has expired");
  await Promise.all([laptop.context.close(), phone.context.close(), third.context.close()]);
});

test("expired codes, a browser's own code and guessing are all refused", async ({ browser }) => {
  const one = await browserWith(browser);
  const two = await browserWith(browser);
  await one.page.getByRole("button", { name: "Get a link code" }).click();
  const code = (await one.page.getByTestId("link-code").locator("strong").textContent())!;

  await one.page.getByLabel("Have a code from another browser?").fill(code);
  await one.page.getByRole("button", { name: "Link this browser" }).click();
  await expect(one.page.locator('p[role="alert"]')).toContainText("made on this browser");

  d1(`UPDATE browser_link_codes SET expires_at = 0 WHERE owner = ${sqlString(await ownerOf(one.context))}`);
  await two.page.getByLabel("Have a code from another browser?").fill(code);
  await two.page.getByRole("button", { name: "Link this browser" }).click();
  await expect(two.page.locator('p[role="alert"]')).toContainText("expired");

  // Ten tries an hour per browser, then it stops answering for a while.
  const statuses = await two.page.evaluate(async () => {
    const out: number[] = [];
    for (let i = 0; i < 10; i++) out.push((await fetch("/api/browser/link/accept", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: "ZZZZ-ZZZZ" }) })).status);
    return out;
  });
  expect(statuses.slice(0, 8).every((status) => status === 400)).toBe(true);
  expect(statuses.at(-1)).toBe(429);
  await Promise.all([one.context.close(), two.context.close()]);
});
