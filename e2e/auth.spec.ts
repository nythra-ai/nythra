import { expect, test } from "@playwright/test";
import { NO_USER_DATA_TABLES, USER_DATA_TABLES } from "../api/src/deletion";
import {
  BASE_URL,
  DUMMY_TURNSTILE_TOKEN,
  REJECT_URL,
  apiHeaders,
  d1,
  emailKey,
  operatorEmail,
  readCode,
  requestCode,
  signIn,
  sqlString,
  uniqueEmail,
  uniqueIp,
  useClientIp,
  verifyCode,
} from "./support/auth";

test.describe.configure({ mode: "serial" });

/** Sessions made for an operator address since a moment (operators are reused across tests and specs). */
const sessionsSince = (email: string, since: number) =>
  d1(`SELECT s.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ${sqlString(email)} AND s.created_at >= ${since}`);
// Operators reuse a few addresses, so each test starts without earlier codes and counters.
test.beforeEach(() => {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM login_codes");
  d1("DELETE FROM sessions");
});

test("signs in with a real emailed code, then logs out", async ({ page, context }) => {
  const email = operatorEmail(1);
  const started = Date.now();
  await useClientIp(context, uniqueIp());

  // Nothing links to sign-in: it is only for operators, who know the address.
  await page.goto("/app");
  await expect(page.getByRole("link", { name: /sign in/i })).toHaveCount(0);
  await page.goto("/app/login");
  await expect(page.getByRole("heading", { name: "Operator sign-in" })).toBeVisible();

  await page.getByLabel("Email").fill(email);
  // The real Turnstile widget (Cloudflare test site key) has to hand over a token first.
  const send = page.getByRole("button", { name: "Send me a code" });
  await expect(send).toBeEnabled({ timeout: 20_000 });
  await send.click();
  await expect(page.getByText(`We sent a six-digit code to ${email}`)).toBeVisible();

  await page.getByLabel("Code").fill(await readCode(page.request, email));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByTestId("nav-account")).toContainText(email);

  await page.getByTestId("nav-account").click();
  await expect(page.getByTestId("account-email")).toHaveText(email);
  await expect(page.getByTestId("account-methods")).toHaveText("Email code");
  await expect(page.getByTestId("session-list").getByText("This device")).toBeVisible();

  // The cookie is HttpOnly, Secure, SameSite=Lax and lasts 30 days.
  const cookie = (await context.cookies()).find((c) => c.name === "__Host-nythra_session");
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
  expect(cookie!.expires * 1000 - Date.now()).toBeGreaterThan(29 * 24 * 3600 * 1000);

  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/login$/);
  await expect(page.getByTestId("nav-account")).toHaveText("This browser");
  expect(await (await page.request.get("/api/me")).json()).toEqual({ user: null });

  const actions = d1<{ action: string }>(
    `SELECT a.action FROM audit_log a JOIN users u ON u.id = a.user_id WHERE u.email = ${sqlString(email)} AND a.created_at >= ${started} ORDER BY a.created_at`,
  ).map((row) => row.action);
  expect(actions).toEqual(["login.email", "logout"]);
});

test("log out everywhere ends the sessions on other devices", async ({ browser }) => {
  const email = operatorEmail(2);
  const laptop = await browser.newContext();
  const phone = await browser.newContext();
  await signIn(laptop.request, email);
  await signIn(phone.request, email);

  const page = await laptop.newPage();
  await page.goto("/app/account");
  await expect(page.getByTestId("session-list").locator("li")).toHaveCount(2);
  await page.getByRole("button", { name: "Log out everywhere" }).click();
  await expect(page).toHaveURL(/\/app\/login$/);

  // The other device is signed out too, on the server, not just by a cookie.
  expect(await (await phone.request.get("/api/me")).json()).toEqual({ user: null });
  const phonePage = await phone.newPage();
  await phonePage.goto("/app/account");
  await expect(phonePage.getByRole("heading", { level: 1, name: "This browser", exact: true })).toBeVisible();
  await expect(phonePage.getByTestId("account-email")).toHaveCount(0);
  expect(d1(`SELECT s.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ${sqlString(email)}`)).toEqual([]);

  await laptop.close();
  await phone.close();
});

test("deleting an operator account removes every row that belongs to it", async ({ browser }) => {
  const email = operatorEmail(3);
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  const other = await browser.newContext();
  await signIn(context.request, email, ip);
  await signIn(other.request, email);
  // Leave an unused code and rate-limit counters behind as well.
  expect((await requestCode(context.request, email, ip)).status()).toBe(200);

  const [user] = d1<{ id: string }>(`SELECT id FROM users WHERE email = ${sqlString(email)}`);
  expect(user).toBeTruthy();
  const userId = user!.id;
  expect(d1(`SELECT id FROM sessions WHERE user_id = ${sqlString(userId)}`)).toHaveLength(2);
  expect(d1(`SELECT key FROM rate_limits WHERE instr(key, ${sqlString(`:${emailKey(email)}:`)}) > 0`).length).toBeGreaterThan(0);

  const page = await context.newPage();
  await page.goto("/app/account");
  const button = page.getByRole("button", { name: "Delete my operator account" });
  await expect(button).toBeDisabled();
  const confirm = page.getByRole("region", { name: "Delete my operator account" }).getByLabel("Type DELETE to confirm");
  await confirm.fill("delete");
  await expect(button).toBeDisabled();
  await confirm.fill("DELETE");
  await button.click();
  await expect(page.getByRole("heading", { name: "Your data has been deleted" })).toBeVisible();

  // Every table is either covered by the deletion registry or declared free of personal data.
  const tables = d1<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map((row) => row.name);
  const unaccounted = tables.filter((name) => !USER_DATA_TABLES.includes(name) && !(name in NO_USER_DATA_TABLES));
  expect(unaccounted, "tables missing from api/src/deletion.ts").toEqual([]);

  // And no row in any table still points at this person.
  for (const table of tables.filter((name) => USER_DATA_TABLES.includes(name))) {
    const columns = d1<{ name: string }>(`PRAGMA table_info(${table})`).map((row) => row.name);
    const checks: string[] = [];
    if (columns.includes("user_id")) checks.push(`user_id = ${sqlString(userId)}`);
    if (columns.includes("id") && table === "users") checks.push(`id = ${sqlString(userId)}`);
    if (columns.includes("email")) checks.push(`email = ${sqlString(email)}`);
    if (columns.includes("subject")) checks.push(`subject = ${sqlString(`user:${userId}`)}`);
    if (table === "rate_limits") checks.push(`instr(key, ${sqlString(`:${emailKey(email)}:`)}) > 0`);
    if (table === "dev_outbox") continue; // checked below: only the confirmation is left
    if (checks.length === 0) continue;
    const left = d1(`SELECT * FROM ${table} WHERE ${checks.join(" OR ")}`);
    expect(left, `rows left in ${table}`).toEqual([]);
  }
  const outbox = d1<{ subject: string }>(`SELECT subject FROM dev_outbox WHERE to_email = ${sqlString(email)}`);
  expect(outbox).toEqual([{ subject: "Your Nythra data has been deleted" }]);
  expect(d1(`SELECT id FROM audit_log WHERE action = 'account.deleted' AND user_id IS NULL`).length).toBeGreaterThan(0);

  // Both devices are signed out.
  expect(await (await other.request.get("/api/me")).json()).toEqual({ user: null });
  expect(await (await context.request.get("/api/me")).json()).toEqual({ user: null });

  await context.close();
  await other.close();
});

test("visitors cannot sign in: an address that is not an operator's gets the same answer and no code", async ({ request }) => {
  const email = uniqueEmail("visitor");
  const response = await requestCode(request, email, uniqueIp());
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
  const outbox = await (await request.get(`${BASE_URL}/api/dev/outbox?to=${encodeURIComponent(email)}`)).json();
  expect(outbox.messages).toEqual([]);
  expect(d1(`SELECT id FROM login_codes WHERE email = ${sqlString(email)}`)).toEqual([]);
});

test("a wrong code five times locks it, even before the right one", async ({ request }) => {
  const email = operatorEmail(4);
  const started = Date.now();
  const ip = uniqueIp();
  expect((await requestCode(request, email, ip)).status()).toBe(200);
  const code = await readCode(request, email);
  const wrong = code === "000000" ? "111111" : "000000";

  const messages: string[] = [];
  for (let i = 0; i < 5; i++) {
    const response = await verifyCode(request, email, wrong, ip);
    expect(response.status()).toBe(400);
    messages.push((await response.json()).error);
  }
  expect(messages[0]).toBe("That code is not right. 4 tries left.");
  expect(messages[3]).toBe("That code is not right. 1 try left.");
  expect(messages[4]).toBe("That code is not right. Ask for a new one.");

  const late = await verifyCode(request, email, code, ip);
  expect(late.status()).toBe(400);
  expect((await late.json()).error).toBe("This code no longer works. Ask for a new one.");
  // No sign-in happened: no session was made for this address during the test.
  expect(sessionsSince(email, started)).toEqual([]);
});

test("an expired code is refused", async ({ request }) => {
  const email = operatorEmail(5);
  const started = Date.now();
  const ip = uniqueIp();
  expect((await requestCode(request, email, ip)).status()).toBe(200);
  const code = await readCode(request, email);
  d1(`UPDATE login_codes SET expires_at = ${Date.now() - 1000} WHERE email = ${sqlString(email)}`);

  const response = await verifyCode(request, email, code, ip);
  expect(response.status()).toBe(400);
  expect((await response.json()).error).toBe("This code has expired. Ask for a new one.");
  // No sign-in happened: no session was made for this address during the test.
  expect(sessionsSince(email, started)).toEqual([]);
});

test("a code works only once", async ({ browser }) => {
  const email = operatorEmail(6);
  const ip = uniqueIp();
  const first = await browser.newContext();
  const second = await browser.newContext();
  expect((await requestCode(first.request, email, ip)).status()).toBe(200);
  const code = await readCode(first.request, email);
  expect((await verifyCode(first.request, email, code, ip)).status()).toBe(200);
  const again = await verifyCode(second.request, email, code, ip);
  expect(again.status()).toBe(400);
  expect(await (await second.request.get("/api/me")).json()).toEqual({ user: null });
  await first.close();
  await second.close();
});

test("a failed or missing human check sends no code", async ({ request }) => {
  const email = operatorEmail(7);
  d1(`DELETE FROM dev_outbox WHERE to_email = ${sqlString(email)}`);
  // This Worker uses Cloudflare's "always fails" Turnstile secret, checked live with siteverify.
  const failed = await request.post(`${REJECT_URL}/api/auth/email/start`, {
    headers: apiHeaders(uniqueIp(), REJECT_URL),
    data: { email, turnstileToken: DUMMY_TURNSTILE_TOKEN },
  });
  expect(failed.status()).toBe(403);
  expect((await failed.json()).error).toBe("The human check did not pass. Try again.");

  const missing = await requestCode(request, email, uniqueIp(), "");
  expect(missing.status()).toBe(403);
  const outbox = await (await request.get(`${BASE_URL}/api/dev/outbox?to=${encodeURIComponent(email)}`)).json();
  expect(outbox.messages).toEqual([]);
});

test("forged or tampered session cookies are ignored", async ({ browser }) => {
  const email = operatorEmail(8);
  const real = await browser.newContext();
  await signIn(real.request, email);
  const value = (await real.cookies()).find((c) => c.name === "__Host-nythra_session")!.value;
  const [token, signature] = decodeURIComponent(value).split(".");

  const attempts = [
    "made-up-session",
    // Real token, signature from another key.
    `${token}.${encodeURIComponent("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")}`,
    // Another token, real signature.
    `${token!.slice(0, -2)}xx.${encodeURIComponent(signature!)}`,
  ];
  for (const forged of attempts) {
    const attacker = await browser.newContext();
    // Sent as a raw header, the way an attacker would.
    const headers = { Cookie: `__Host-nythra_session=${forged}` };
    expect(await (await attacker.request.get("/api/me", { headers })).json()).toEqual({ user: null });
    expect((await attacker.request.get("/api/account/sessions", { headers })).status()).toBe(401);
    await attacker.close();
  }
  // Control: the genuine value sent the same way is accepted, so the rejections above are real.
  const genuine = await browser.newContext();
  const ok = await genuine.request.get("/api/me", { headers: { Cookie: `__Host-nythra_session=${value}` } });
  expect((await ok.json()).user.email).toBe(email);
  await genuine.close();
  // The real cookie still works.
  expect((await (await real.request.get("/api/me")).json()).user.email).toBe(email);
  await real.close();
});

test("codes are rate limited per address and per network", async ({ request }) => {
  const email = operatorEmail(1);
  const ip = uniqueIp();
  for (let i = 0; i < 5; i++) expect((await requestCode(request, email, ip)).status()).toBe(200);
  const blocked = await requestCode(request, email, ip);
  expect(blocked.status()).toBe(429);
  expect(Number(blocked.headers()["retry-after"])).toBeGreaterThan(0);
  expect((await blocked.json()).error).toBe("Too many codes for this address. Try again later.");

  // One network asking for many different addresses is limited too; another network is not.
  const busy = uniqueIp();
  const statuses: number[] = [];
  for (let i = 0; i < 21; i++) statuses.push((await requestCode(request, uniqueEmail("net"), busy)).status());
  expect(statuses.slice(0, 20).every((status) => status === 200)).toBe(true);
  expect(statuses[20]).toBe(429);
  expect((await requestCode(request, uniqueEmail("net"), uniqueIp())).status()).toBe(200);
});

test("requests from other sites cannot change anything", async ({ browser }) => {
  const email = operatorEmail(2);
  const context = await browser.newContext();
  await signIn(context.request, email);

  const foreign = await context.request.post("/api/auth/logout-all", {
    headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
    data: "{}",
  });
  expect(foreign.status()).toBe(403);
  const form = await context.request.post("/api/account/delete", {
    headers: { Origin: BASE_URL },
    form: { confirm: "DELETE" },
  });
  expect(form.status()).toBe(403);
  const noOrigin = await context.request.post("/api/auth/logout", { data: {} });
  expect(noOrigin.status()).toBe(403);

  // Still signed in, account still there.
  expect((await (await context.request.get("/api/me")).json()).user.email).toBe(email);
  expect(d1(`SELECT id FROM users WHERE email = ${sqlString(email)}`)).toHaveLength(1);
  await context.close();
});

test("the login page only offers methods that really work", async ({ page }) => {
  await page.goto("/app/login");
  // The e2e Worker has no Google client configured, so there is no Google button.
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByRole("link", { name: "Continue with Google" })).toHaveCount(0);
  const methods = await (await page.request.get("/api/auth/methods")).json();
  expect(methods).toEqual({ email: true, google: false, turnstileSiteKey: "1x00000000000000000000AA" });
  // Google sign-in without a client goes back with a clear message, not to Google.
  await page.goto("/api/auth/google/start");
  await expect(page).toHaveURL(/\/app\/login\?error=google_unavailable$/);
  await expect(page.getByRole("alert").filter({ hasText: "Google sign-in" })).toHaveText(
    "Google sign-in is not available right now.",
  );
});
