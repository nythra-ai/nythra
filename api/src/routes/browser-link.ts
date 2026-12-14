import { Hono } from "hono";
import { setSignedCookie } from "hono/cookie";
import { LIMITS } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { auditStatement } from "../lib/audit";
import { hmacHex } from "../lib/crypto";
import { fail, readJson } from "../lib/http";
import { decryptSecret, encryptSecret } from "../lib/overrides";
import { NO_OWNER, ownerKey } from "../lib/owner";
import { hitRateLimit } from "../lib/rate-limit";
import { BROWSER_COOKIE_SECONDS, GUEST_COOKIE, browserCookie } from "../lib/session";
import { browserMergeStatements } from "../deletion";

/**
 * Use Nythra on another browser, without accounts: this browser makes a one-time code; another
 * browser that enters it within minutes gets the same browser id, so both see the same chats,
 * results, watchers and daily limits. What the second browser had is moved over, not lost.
 */
export const browserLink = new Hono<AppEnv>();

const HOUR_MS = 60 * 60 * 1000;
/** No 0/O, 1/I/L: codes are read off one screen and typed on another. */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** A new code, shown as "ABCD-EFGH". */
export function makeCode(random: Uint8Array = crypto.getRandomValues(new Uint8Array(8))): string {
  const chars = [...random.slice(0, 8)].map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/** What a person typed, as the code it means, or null. Pure. */
export function normalizeCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const clean = input.toUpperCase().replace(/[\s-]/g, "");
  if (!/^[2-9A-HJ-KM-NP-Z]{8}$/.test(clean)) return null;
  return `${clean.slice(0, 4)}-${clean.slice(4)}`;
}

const codeHash = (secret: string, code: string) => hmacHex(secret, `browser-link:${code}`);

browserLink.post("/browser/link", async (c) => {
  const owner = ownerKey(c);
  const secret = c.var.config.sessionSecret;
  if (!owner || !secret) return fail(c, 401, NO_OWNER);
  const limit = await hitRateLimit(c.env.DB, "link-code", owner, LIMITS.browserLinks.codesPerHour, HOUR_MS);
  if (!limit.allowed) return fail(c, 429, "Too many codes in the last hour. Use the last one, or wait a little.");
  const cookie = await browserCookie(c, false);
  if (!cookie) return fail(c, 401, NO_OWNER);
  const code = makeCode();
  const now = Date.now();
  const expiresAt = now + LIMITS.browserLinks.codeMinutes * 60_000;
  await c.env.DB.batch([
    // One live code per browser: a new one replaces the last.
    c.env.DB.prepare("DELETE FROM browser_link_codes WHERE owner = ?1 OR expires_at < ?2").bind(owner, now),
    c.env.DB.prepare("INSERT INTO browser_link_codes (code_hash, owner, cookie, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(
      await codeHash(secret, code),
      owner,
      await encryptSecret(secret, cookie),
      now,
      expiresAt,
    ),
  ]);
  return c.json({ code, expiresAt: new Date(expiresAt).toISOString() });
});

browserLink.post("/browser/link/accept", async (c) => {
  const owner = ownerKey(c);
  const secret = c.var.config.sessionSecret;
  if (!owner || !secret) return fail(c, 401, NO_OWNER);
  const perBrowser = await hitRateLimit(c.env.DB, "link-try", owner, LIMITS.browserLinks.attemptsPerHour, HOUR_MS);
  const perNetwork = await hitRateLimit(c.env.DB, "link-try-ip", c.var.ipKey, LIMITS.browserLinks.attemptsPerHour * 3, HOUR_MS);
  if (!perBrowser.allowed || !perNetwork.allowed) return fail(c, 429, "Too many tries in the last hour. Please wait a little.");
  const code = normalizeCode((await readJson(c))?.code);
  if (!code) return fail(c, 400, "A code has 8 letters and numbers, like ABCD-2345.");
  const hash = await codeHash(secret, code);
  const row = await c.env.DB.prepare("SELECT owner, cookie, expires_at FROM browser_link_codes WHERE code_hash = ?1").bind(hash).first<{ owner: string; cookie: string; expires_at: number }>();
  if (!row || row.expires_at < Date.now()) return fail(c, 400, "This code is not valid, or it has expired. Make a new one on the other browser.");
  if (row.owner === owner) return fail(c, 400, "This code was made on this browser. Enter it on the other one.");
  const cookie = await decryptSecret(secret, row.cookie);
  if (!cookie) return fail(c, 400, "This code can no longer be used. Make a new one on the other browser.");
  // One use only; then this browser's things move over and it takes the other browser's id.
  const used = await c.env.DB.prepare("DELETE FROM browser_link_codes WHERE code_hash = ?1").bind(hash).run();
  if (!used.meta.changes) return fail(c, 400, "This code was just used. Make a new one on the other browser.");
  await c.env.DB.batch([...browserMergeStatements(c.env.DB, owner, row.owner), auditStatement(c.env.DB, null, "browser.linked")]);
  await setSignedCookie(c, GUEST_COOKIE, cookie, secret, { prefix: "host", httpOnly: true, sameSite: "Lax", maxAge: BROWSER_COOKIE_SECONDS });
  return c.json({ ok: true });
});
