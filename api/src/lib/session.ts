import type { Context } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { LIMITS } from "@nythra/shared";
import type { AppEnv, CurrentSession, SessionUser } from "./app-env";
import { randomToken, sha256Hex } from "./crypto";

/** Cookie names; the browser adds the `__Host-` prefix rules (Secure, Path=/, no Domain). */
export const SESSION_COOKIE = "nythra_session";
export const GUEST_COOKIE = "nythra_guest";

const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_MS = LIMITS.auth.sessionDays * DAY_MS;
/** Activity is written back at most this often, to keep D1 writes low. */
const TOUCH_EVERY_MS = 15 * 60 * 1000;

type UserRow = {
  user_id: string;
  email: string;
  display_name: string | null;
  google_sub: string | null;
  user_created_at: number;
  last_seen_at: number;
};

function toUser(row: UserRow): SessionUser {
  return {
    id: row.user_id,
    email: row.email,
    displayName: row.display_name,
    googleSub: row.google_sub,
    createdAt: row.user_created_at,
  };
}

/** The session token from the signed cookie, or null when missing or tampered with. */
async function readToken(c: Context<AppEnv>): Promise<string | null> {
  const secret = c.var.config.sessionSecret;
  if (!secret) return null;
  const value = await getSignedCookie(c, secret, SESSION_COOKIE, "host");
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Finds the live session for this request. Sessions are stored by the SHA-256 of their token. */
export async function loadSession(c: Context<AppEnv>): Promise<CurrentSession | null> {
  const token = await readToken(c);
  if (!token) return null;
  const idHash = await sha256Hex(token);
  const now = Date.now();
  const row = await c.env.DB.prepare(
    `SELECT s.user_id, s.last_seen_at, u.email, u.display_name, u.google_sub, u.created_at AS user_created_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ?1 AND s.expires_at > ?2`,
  )
    .bind(idHash, now)
    .first<UserRow>();
  if (!row) return null;

  if (now - row.last_seen_at > TOUCH_EVERY_MS) {
    c.executionCtx.waitUntil(
      c.env.DB.batch([
        c.env.DB.prepare("UPDATE sessions SET last_seen_at = ?1 WHERE id = ?2").bind(now, idHash),
        c.env.DB.prepare("UPDATE users SET last_seen_at = ?1 WHERE id = ?2").bind(now, row.user_id),
      ]),
    );
  }
  return { idHash, user: toUser(row) };
}

/**
 * Starts a new session for `userId` and sets the cookie. Any session the browser already had is
 * ended first, so a login always gets a fresh id. `extra` statements run in the same batch.
 */
export async function startSession(c: Context<AppEnv>, userId: string, extra: D1PreparedStatement[] = []) {
  const secret = c.var.config.sessionSecret;
  if (!secret) throw new Error("Sessions are not configured");

  const previous = await readToken(c);
  const token = randomToken(32);
  const now = Date.now();
  const statements: D1PreparedStatement[] = [];
  if (previous) {
    statements.push(c.env.DB.prepare("DELETE FROM sessions WHERE id = ?1").bind(await sha256Hex(previous)));
  }
  const userAgent = (c.req.header("User-Agent") ?? "").slice(0, 240) || null;
  statements.push(
    c.env.DB.prepare(
      "INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at, user_agent) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    ).bind(await sha256Hex(token), userId, now, now + SESSION_MS, now, userAgent),
    c.env.DB.prepare("UPDATE users SET last_seen_at = ?1 WHERE id = ?2").bind(now, userId),
    ...extra,
  );
  await c.env.DB.batch(statements);

  await setSignedCookie(c, SESSION_COOKIE, token, secret, {
    prefix: "host",
    httpOnly: true,
    sameSite: "Lax",
    maxAge: Math.floor(SESSION_MS / 1000),
  });
}

export function clearSessionCookie(c: Context<AppEnv>) {
  deleteCookie(c, SESSION_COOKIE, { prefix: "host", httpOnly: true, sameSite: "Lax" });
}

/** How long the browser cookie lives without a visit (the most browsers allow); each page load renews it. */
export const BROWSER_COOKIE_SECONDS = 400 * 24 * 60 * 60;

/**
 * The browser's id: random, signed, no personal data. There are no visitor accounts, so this cookie is
 * what owns a visitor's conversations, tasks, watchers and saved results. Made on the first request;
 * `renew` sets it again so it keeps living while the browser keeps coming back.
 */
export async function browserCookie(c: Context<AppEnv>, renew: boolean): Promise<string | null> {
  const secret = c.var.config.sessionSecret;
  if (!secret) return null;
  const existing = await getSignedCookie(c, secret, GUEST_COOKIE, "host");
  const value = typeof existing === "string" && existing.length > 0 ? existing : null;
  if (value && !renew) return value;
  const id = value ?? randomToken(18);
  await setSignedCookie(c, GUEST_COOKIE, id, secret, { prefix: "host", httpOnly: true, sameSite: "Lax", maxAge: BROWSER_COOKIE_SECONDS });
  return id;
}

/** Kept for callers that only need the cookie to exist. */
export async function ensureGuestCookie(c: Context<AppEnv>): Promise<void> {
  await browserCookie(c, false);
}
