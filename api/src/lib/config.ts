/**
 * Everything the Worker reads from its environment, checked in one place.
 * Missing configuration turns a feature off (fail closed); it never falls back to something insecure.
 */

/** Values set with `wrangler secret` (production) or `.dev.vars` (local). */
export type Secrets = {
  SESSION_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
  RESEND_API_KEY?: string;
  GOOGLE_CLIENT_SECRET?: string;
};

/** Plain variables, from `vars` in wrangler.jsonc, overridable in `.dev.vars`. */
export type Vars = {
  APP_VERSION: string;
  ENVIRONMENT?: string;
  APP_ORIGIN?: string;
  TURNSTILE_SITE_KEY?: string;
  EMAIL_FROM?: string;
  GOOGLE_CLIENT_ID?: string;
  /** "1" sends email through Resend during local development too. */
  EMAIL_SEND_IN_DEV?: string;
};

export type Bindings = { DB: D1Database; ASSETS: Fetcher } & Vars & Secrets;

const MIN_SECRET_LENGTH = 32;

export type Config = {
  isDev: boolean;
  /** HMAC key for cookies, codes and hashed identifiers; null means auth is off. */
  sessionSecret: string | null;
  /** Origins allowed to send state-changing requests, besides the request's own origin. */
  allowedOrigins: string[];
  /** Public origin used to build absolute URLs (OAuth redirect). */
  primaryOrigin: string | null;
  turnstile: { siteKey: string; secretKey: string } | null;
  email: { resendKey: string | null; from: string; sendInDev: boolean } | null;
  google: { clientId: string; clientSecret: string } | null;
};

function clean(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function readConfig(env: Vars & Secrets): Config {
  const isDev = env.ENVIRONMENT === "development";
  const secret = clean(env.SESSION_SECRET);
  const sessionSecret = secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;

  const allowedOrigins = (env.APP_ORIGIN ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter((origin) => /^https?:\/\/[^/\s]+$/.test(origin));

  const siteKey = clean(env.TURNSTILE_SITE_KEY);
  const turnstileSecret = clean(env.TURNSTILE_SECRET_KEY);

  const resendKey = clean(env.RESEND_API_KEY);
  const from = clean(env.EMAIL_FROM) ?? "Nythra <onboarding@resend.dev>";
  const sendInDev = env.EMAIL_SEND_IN_DEV === "1";
  // In development email lands in the dev outbox; in production it needs Resend.
  const email = isDev || resendKey ? { resendKey, from, sendInDev } : null;

  const clientId = clean(env.GOOGLE_CLIENT_ID);
  const clientSecret = clean(env.GOOGLE_CLIENT_SECRET);

  return {
    isDev,
    sessionSecret,
    allowedOrigins,
    primaryOrigin: allowedOrigins[0] ?? null,
    turnstile: siteKey && turnstileSecret ? { siteKey, secretKey: turnstileSecret } : null,
    email,
    google: clientId && clientSecret ? { clientId, clientSecret } : null,
  };
}
