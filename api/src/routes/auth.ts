import { Hono } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { LIMITS } from "@nythra/shared";
import type { AuthMethodsResponse } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { auditStatement } from "../lib/audit";
import { hmacHex, randomToken, sha256Base64url, sixDigitCode, timingSafeEqual } from "../lib/crypto";
import { normalizeEmail } from "../lib/email-address";
import { fail, readJson, tooMany } from "../lib/http";
import { EmailUnavailableError, sendEmail } from "../lib/mailer";
import { hitRateLimit, pruneRateLimits } from "../lib/rate-limit";
import { clearSessionCookie, startSession } from "../lib/session";
import { verifyTurnstile } from "../lib/turnstile";

const HOUR_MS = 60 * 60 * 1000;
const CODE_MS = LIMITS.auth.codeTtlMinutes * 60 * 1000;
const OAUTH_COOKIE = "nythra_oauth";
const OAUTH_MS = 10 * 60 * 1000;

export const auth = new Hono<AppEnv>();

/** Which sign-in methods are really configured. */
auth.get("/methods", (c) => {
  const { config } = c.var;
  const ready = Boolean(config.sessionSecret);
  const body: AuthMethodsResponse = {
    email: ready && Boolean(config.email && config.turnstile),
    google: ready && Boolean(config.google),
    turnstileSiteKey: ready && config.email ? (config.turnstile?.siteKey ?? null) : null,
  };
  return c.json(body);
});

export async function emailKey(secret: string, email: string) {
  return hmacHex(secret, `email:${email}`);
}

function codeHash(secret: string, email: string, code: string) {
  return hmacHex(secret, `code:${email}:${code}`);
}

/** Step 1: send a six-digit code. The answer is the same whether or not an account exists. */
auth.post("/email/start", async (c) => {
  const { config, ipKey } = c.var;
  if (!config.sessionSecret || !config.email || !config.turnstile) {
    return fail(c, 503, "Email sign-in is not available right now.");
  }
  const body = await readJson(c);
  const email = normalizeEmail(body?.email);
  if (!email) return fail(c, 400, "Enter a valid email address.");

  const ip = c.req.header("CF-Connecting-IP") ?? null;
  if (!(await verifyTurnstile(config.turnstile.secretKey, body?.turnstileToken, ip))) {
    return fail(c, 403, "The human check did not pass. Try again.");
  }

  const perIp = await hitRateLimit(c.env.DB, "code-ip", ipKey, LIMITS.auth.codesPerIpPerHour, HOUR_MS);
  if (!perIp.allowed) return tooMany(c, perIp.retryAfterSeconds, "Too many codes from this network. Try again later.");
  // Visitors never sign in (there are no visitor accounts); only operators can. Everyone gets the same
  // answer, so the form does not reveal who the operators are, but codes go only to operator addresses.
  if (!config.adminEmails.includes(email) && !config.guardianEmails.includes(email)) {
    c.executionCtx.waitUntil(pruneRateLimits(c.env.DB, Date.now()));
    return c.json({ ok: true });
  }
  const subject = await emailKey(config.sessionSecret, email);
  const perEmail = await hitRateLimit(c.env.DB, "code-email", subject, LIMITS.auth.codesPerEmailPerHour, HOUR_MS);
  if (!perEmail.allowed) {
    return tooMany(c, perEmail.retryAfterSeconds, "Too many codes for this address. Try again later.");
  }

  const code = sixDigitCode();
  const now = Date.now();
  // A new code replaces any earlier one for this address.
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM login_codes WHERE email = ?1 OR expires_at < ?2").bind(email, now - HOUR_MS),
    c.env.DB.prepare(
      "INSERT INTO login_codes (id, email, code_hash, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)",
    ).bind(randomToken(16), email, await codeHash(config.sessionSecret, email, code), now, now + CODE_MS),
  ]);

  try {
    await sendEmail(c.env.DB, config, {
      to: email,
      subject: `${code} is your Nythra sign-in code`,
      text: [
        `Your Nythra sign-in code is ${code}`,
        `It works once and expires in ${LIMITS.auth.codeTtlMinutes} minutes.`,
        "If you did not ask for this code, you can ignore this email. Nobody can sign in without it.",
      ].join("\n\n"),
    }, { feature: "auth.code", userId: null });
  } catch (error) {
    if (error instanceof EmailUnavailableError) return fail(c, 503, "The code could not be sent. Try again later.");
    throw error;
  }

  c.executionCtx.waitUntil(pruneRateLimits(c.env.DB, now));
  return c.json({ ok: true });
});

type CodeRow = { id: string; code_hash: string; expires_at: number; attempts: number };

/** Step 2: check the code and sign in. Every try counts, right or wrong. */
auth.post("/email/verify", async (c) => {
  const { config, ipKey } = c.var;
  if (!config.sessionSecret) return fail(c, 503, "Email sign-in is not available right now.");
  const body = await readJson(c);
  const email = normalizeEmail(body?.email);
  const code = typeof body?.code === "string" ? body.code.replace(/\s+/g, "") : "";
  if (!email || !/^\d{6}$/.test(code)) return fail(c, 400, "Enter the six-digit code from the email.");

  const perIp = await hitRateLimit(c.env.DB, "verify-ip", ipKey, LIMITS.auth.verifiesPerIpPerHour, HOUR_MS);
  if (!perIp.allowed) return tooMany(c, perIp.retryAfterSeconds, "Too many tries from this network. Try again later.");

  const now = Date.now();
  // Count the try before comparing, atomically, so parallel guesses cannot exceed the limit.
  const row = await c.env.DB.prepare(
    `UPDATE login_codes SET attempts = attempts + 1
     WHERE id = (SELECT id FROM login_codes WHERE email = ?1 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1)
       AND attempts < ?2
     RETURNING id, code_hash, expires_at, attempts`,
  )
    .bind(email, LIMITS.auth.codeMaxAttempts)
    .first<CodeRow>();

  if (!row) return fail(c, 400, "This code no longer works. Ask for a new one.");
  if (row.expires_at <= now) return fail(c, 400, "This code has expired. Ask for a new one.");

  const expected = await codeHash(config.sessionSecret, email, code);
  if (!timingSafeEqual(expected, row.code_hash)) {
    const left = LIMITS.auth.codeMaxAttempts - row.attempts;
    return fail(
      c,
      400,
      left > 0 ? `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.` : "That code is not right. Ask for a new one.",
    );
  }

  // Single use: only one request can consume the code.
  const consumed = await c.env.DB.prepare(
    "UPDATE login_codes SET consumed_at = ?1 WHERE id = ?2 AND consumed_at IS NULL RETURNING id",
  )
    .bind(now, row.id)
    .first();
  if (!consumed) return fail(c, 400, "This code no longer works. Ask for a new one.");

  const user = await c.env.DB.prepare(
    `INSERT INTO users (id, email, created_at, last_seen_at) VALUES (?1, ?2, ?3, ?3)
     ON CONFLICT(email) DO UPDATE SET last_seen_at = excluded.last_seen_at
     RETURNING id`,
  )
    .bind(randomToken(16), email, now)
    .first<{ id: string }>();
  if (!user) throw new Error("User upsert returned nothing");

  await startSession(c, user.id, [
    c.env.DB.prepare("DELETE FROM login_codes WHERE id = ?1").bind(row.id),
    auditStatement(c.env.DB, user.id, "login.email"),
  ]);
  return c.json({ ok: true });
});

/** Google sign-in, step 1: redirect to Google with PKCE and a state bound to this browser. */
auth.get("/google/start", async (c) => {
  const { config, ipKey } = c.var;
  if (!config.sessionSecret || !config.google) return c.redirect("/app/login?error=google_unavailable", 302);

  const limit = await hitRateLimit(c.env.DB, "google-ip", ipKey, LIMITS.auth.googleStartsPerIpPerHour, HOUR_MS);
  if (!limit.allowed) return c.redirect("/app/login?error=rate_limited", 302);

  const state = randomToken(24);
  const verifier = randomToken(48);
  await setSignedCookie(c, OAUTH_COOKIE, `${state}.${verifier}`, config.sessionSecret, {
    prefix: "host",
    httpOnly: true,
    // Lax still sends the cookie on Google's top-level redirect back to us.
    sameSite: "Lax",
    maxAge: Math.floor(OAUTH_MS / 1000),
  });

  const origin = config.primaryOrigin ?? new URL(c.req.url).origin;
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: `${origin}/api/auth/google/callback`,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: await sha256Base64url(verifier),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return c.redirect(url.toString(), 302);
});

type GoogleClaims = {
  iss?: string;
  aud?: string;
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  exp?: number;
};

function decodeJwtPayload(jwt: string): GoogleClaims | null {
  const part = jwt.split(".")[1];
  if (!part) return null;
  try {
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(json, (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as GoogleClaims;
  } catch {
    return null;
  }
}

/** Google sign-in, step 2: check state, swap the code for an ID token, sign in. */
auth.get("/google/callback", async (c) => {
  const { config } = c.var;
  const failTo = (reason: string) => c.redirect(`/app/login?error=${reason}`, 302);
  if (!config.sessionSecret || !config.google) return failTo("google_unavailable");

  const stored = await getSignedCookie(c, config.sessionSecret, OAUTH_COOKIE, "host");
  deleteCookie(c, OAUTH_COOKIE, { prefix: "host", httpOnly: true, sameSite: "Lax" });
  const [state, verifier] = typeof stored === "string" ? stored.split(".") : [];
  const returnedState = c.req.query("state");
  if (!state || !verifier || !returnedState || !timingSafeEqual(state, returnedState)) return failTo("google_failed");
  if (c.req.query("error")) return failTo("google_cancelled");
  const code = c.req.query("code");
  if (!code) return failTo("google_failed");

  const origin = config.primaryOrigin ?? new URL(c.req.url).origin;
  let claims: GoogleClaims | null = null;
  try {
    // The ID token comes straight from Google's token endpoint over TLS, so its claims can be
    // trusted without a separate signature check (OpenID Connect Core 3.1.3.7).
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.google.clientId,
        client_secret: config.google.clientSecret,
        redirect_uri: `${origin}/api/auth/google/callback`,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
    });
    if (response.ok) {
      const tokens = (await response.json()) as { id_token?: unknown };
      if (typeof tokens.id_token === "string") claims = decodeJwtPayload(tokens.id_token);
    } else {
      console.error(`Google token exchange failed: ${response.status}`);
    }
  } catch {
    claims = null;
  }

  const now = Date.now();
  const email = normalizeEmail(claims?.email);
  const verified = claims?.email_verified === true || claims?.email_verified === "true";
  const issuerOk = claims?.iss === "https://accounts.google.com" || claims?.iss === "accounts.google.com";
  if (
    !claims ||
    !issuerOk ||
    claims.aud !== config.google.clientId ||
    typeof claims.exp !== "number" ||
    claims.exp * 1000 < now ||
    !claims.sub ||
    !email ||
    !verified
  ) {
    return failTo("google_failed");
  }
  // Only operators have accounts.
  if (!config.adminEmails.includes(email) && !config.guardianEmails.includes(email)) return failTo("google_failed");
  const name = typeof claims.name === "string" ? claims.name.slice(0, 120) : null;

  // Same Google account → same user. A verified Google email that matches an email account links to it.
  const bySub = await c.env.DB.prepare("SELECT id FROM users WHERE google_sub = ?1").bind(claims.sub).first<{ id: string }>();
  let userId = bySub?.id ?? null;
  if (!userId) {
    const linked = await c.env.DB.prepare(
      `INSERT INTO users (id, email, display_name, google_sub, created_at, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
       ON CONFLICT(email) DO UPDATE SET google_sub = excluded.google_sub,
         display_name = COALESCE(users.display_name, excluded.display_name)
       WHERE users.google_sub IS NULL
       RETURNING id`,
    )
      .bind(randomToken(16), email, name, claims.sub, now)
      .first<{ id: string }>();
    userId = linked?.id ?? null;
  }
  // The email belongs to an account already linked to a different Google account.
  if (!userId) return failTo("google_conflict");

  await startSession(c, userId, [auditStatement(c.env.DB, userId, "login.google")]);
  return c.redirect("/app", 302);
});

auth.post("/logout", async (c) => {
  const { session } = c.var;
  if (session) {
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM sessions WHERE id = ?1").bind(session.idHash),
      auditStatement(c.env.DB, session.user.id, "logout"),
    ]);
  }
  clearSessionCookie(c);
  return c.json({ ok: true });
});

auth.post("/logout-all", async (c) => {
  const { session } = c.var;
  if (!session) return fail(c, 401, "You are not signed in.");
  const result = await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?1").bind(session.user.id),
    auditStatement(c.env.DB, session.user.id, "logout.everywhere"),
  ]);
  clearSessionCookie(c);
  return c.json({ ok: true, ended: result[0]?.meta.changes ?? 0 });
});
