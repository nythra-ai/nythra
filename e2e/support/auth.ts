import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createHmac, randomBytes } from "node:crypto";
import path from "node:path";
import { expect, type APIRequestContext, type BrowserContext } from "@playwright/test";

/** Same values as api/scripts/e2e-serve.mjs. */
export const BASE_URL = "http://127.0.0.1:8788";
export const REJECT_URL = "http://127.0.0.1:8789";
export const E2E_SECRET = "e2e-only-session-secret-not-used-anywhere-else-000";
export const DUMMY_TURNSTILE_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

const API_DIR = path.resolve(__dirname, "../../api");

/** One of the operator addresses the e2e Worker lets sign in (GUARDIAN_EMAILS in api/scripts/e2e-serve.mjs). */
export function operatorEmail(n: number): string {
  return `operator-${n}-e2e@example.test`;
}

export function uniqueEmail(label: string): string {
  return `${label}-${randomBytes(5).toString("hex")}@example.test`;
}

/** A documentation-range IP per test, so rate-limit counters never leak between tests. */
export function uniqueIp(): string {
  const bytes = randomBytes(2);
  return `198.51.${bytes[0]}.${bytes[1]}`;
}

export function apiHeaders(ip: string, origin = BASE_URL): Record<string, string> {
  return { Origin: origin, "CF-Connecting-IP": ip };
}

/** Reads the newest sign-in code sent to `email` from the dev outbox. */
export async function readCode(request: APIRequestContext, email: string): Promise<string> {
  let code: string | null = null;
  await expect
    .poll(async () => {
      const response = await request.get(`${BASE_URL}/api/dev/outbox?to=${encodeURIComponent(email)}`);
      const { messages } = (await response.json()) as { messages: { subject: string; body: string }[] };
      const match = messages.find((message) => /sign-in code/.test(message.subject))?.body.match(/code is (\d{6})/);
      code = match?.[1] ?? null;
      return code;
    })
    .not.toBeNull();
  return code as unknown as string;
}

export async function requestCode(request: APIRequestContext, email: string, ip: string, token = DUMMY_TURNSTILE_TOKEN) {
  return request.post(`${BASE_URL}/api/auth/email/start`, {
    headers: apiHeaders(ip),
    data: { email, turnstileToken: token },
  });
}

export async function verifyCode(request: APIRequestContext, email: string, code: string, ip: string) {
  return request.post(`${BASE_URL}/api/auth/email/verify`, { headers: apiHeaders(ip), data: { email, code } });
}

/** Full sign-in through the real API; cookies land in `request`'s jar. */
export async function signIn(request: APIRequestContext, email: string, ip = uniqueIp()) {
  expect((await requestCode(request, email, ip)).status()).toBe(200);
  const code = await readCode(request, email);
  const response = await verifyCode(request, email, code, ip);
  expect(response.status()).toBe(200);
}

export function emailKey(email: string): string {
  return createHmac("sha256", E2E_SECRET).update(`email:${email}`).digest("hex");
}

/**
 * Runs SQL against the e2e Worker's local D1, the same database the Worker uses.
 * The running Worker can hold the SQLite file briefly (SQLITE_BUSY), so busy errors are retried.
 */
export function d1<T = Record<string, unknown>>(sql: string): T[] {
  for (let attempt = 1; ; attempt++) {
    try {
      const output = execFileSync(
        "npx",
        ["wrangler", "d1", "execute", "nythra", "--local", "--persist-to", ".wrangler/e2e-main", "--json", "--command", sql],
        // A wrangler call that hangs (it happens under load) is killed and tried again instead of
        // holding the whole test for minutes.
        { cwd: API_DIR, encoding: "utf8", env: { ...process.env, CI: "1" }, stdio: ["ignore", "pipe", "pipe"], timeout: 60_000, killSignal: "SIGKILL" },
      );
      const parsed = JSON.parse(output) as { results: T[] }[];
      return parsed.flatMap((part) => part.results);
    } catch (error) {
      const text = String((error as { stdout?: string; stderr?: string }).stdout ?? "") + String((error as { stderr?: string }).stderr ?? "");
      const timedOut = (error as { code?: string; signal?: string }).code === "ETIMEDOUT" || (error as { signal?: string }).signal === "SIGKILL";
      if (attempt >= 6 || !(timedOut || /SQLITE_BUSY|database is locked/i.test(text))) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250 * attempt);
    }
  }
}

export function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Sends a per-test client IP to the e2e Worker only. (A global extra header would also go to
 * Cloudflare's Turnstile servers, which reject requests carrying CF-Connecting-IP.)
 */
export async function useClientIp(context: BrowserContext, ip: string) {
  await context.route(`${BASE_URL}/api/**`, (route) =>
    route.continue({ headers: { ...route.request().headers(), "cf-connecting-ip": ip } }),
  );
}

/** Same as ADMIN_EMAILS in api/scripts/e2e-serve.mjs. */
export const ADMIN_EMAIL = "admin-e2e@example.test";

/** True when the e2e Worker got real provider keys (env or api/.dev.vars). */
export function hasProviderKey(name: "OPENROUTER_API_KEY" | "TAVILY_API_KEY"): boolean {
  if (process.env[name]) return true;
  const file = path.join(API_DIR, ".dev.vars");
  if (!existsSync(file)) return false;
  return readFileSync(file, "utf8")
    .split("\n")
    .some((line) => line.startsWith(`${name}=`) && line.length > name.length + 1);
}

/**
 * A visitor: there are no visitor accounts, so a fresh browser context is a new person. Makes the
 * browser cookie (via /api/me) and returns the owner key the Worker files this browser's data under.
 */
export async function visitor(context: BrowserContext, ip = uniqueIp()): Promise<string> {
  const response = await context.request.get(`${BASE_URL}/api/me`, { headers: apiHeaders(ip) });
  expect(response.ok()).toBe(true);
  return ownerOf(context);
}

/** The owner key of a context's browser cookie: "guest:" + HMAC of the cookie value, as the Worker computes it. */
export async function ownerOf(context: BrowserContext): Promise<string> {
  const cookie = (await context.cookies(BASE_URL)).find((item) => item.name === "__Host-nythra_guest");
  if (!cookie) throw new Error("The browser has no Nythra cookie yet.");
  const raw = decodeURIComponent(cookie.value).split(".")[0]!;
  return `guest:${createHmac("sha256", E2E_SECRET).update(`guest:${raw}`).digest("hex")}`;
}
