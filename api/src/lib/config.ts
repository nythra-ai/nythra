import { LIMITS } from "@nythra/shared";
import type { TaskParams } from "../tasks/engine";
import type { WatchParams } from "../watchers/run";

type Widen<T> = T extends number ? number : { [K in keyof T]: Widen<T[K]> };
export type Limits = Widen<typeof LIMITS>;

/** Copies numbers from `override` onto `base`, key by key; anything else is ignored. */
export function mergeLimits(base: Limits, override: unknown): Limits {
  const merge = (target: Record<string, unknown>, patch: unknown): Record<string, unknown> => {
    const out: Record<string, unknown> = { ...target };
    if (!patch || typeof patch !== "object") return out;
    for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
      const current = target[key];
      if (typeof current === "number" && typeof value === "number" && Number.isFinite(value) && value >= 0) {
        out[key] = value;
      } else if (current && typeof current === "object") {
        out[key] = merge(current as Record<string, unknown>, value);
      }
    }
    return out;
  };
  return merge(base as unknown as Record<string, unknown>, override) as unknown as Limits;
}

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
  OPENROUTER_API_KEY?: string;
  TAVILY_API_KEY?: string;
  /** Comma-separated emails allowed into /app/admin. Kept secret: it names people. */
  ADMIN_EMAILS?: string;
  /** Comma-separated emails of the guardians who approve dangerous admin actions (2 of 3). Secret: it names people. */
  GUARDIAN_EMAILS?: string;
  /** Google API key for PageSpeed Insights and the Chrome UX Report (Visibility Check speed). */
  GOOGLE_API_KEY?: string;
  /** Twelve Data key for Trade Lab's shared price data. The free Basic plan is internal use only. */
  TWELVE_DATA_API_KEY?: string;
};

/** Plain variables, from `vars` in wrangler.jsonc, overridable in `.dev.vars`. */
export type Vars = {
  APP_VERSION: string;
  ENVIRONMENT?: string;
  APP_ORIGIN?: string;
  /** Where the Docs live when they have a host of their own (https://docs.nythra.run); empty = /docs here. */
  DOCS_ORIGIN?: string;
  TURNSTILE_SITE_KEY?: string;
  EMAIL_FROM?: string;
  GOOGLE_CLIENT_ID?: string;
  /** "1" sends email through Resend during local development too. */
  EMAIL_SEND_IN_DEV?: string;
  /** Development only: JSON that overrides numbers in LIMITS, so tests can use tiny budgets. */
  TEST_LIMITS?: string;
  /** Development only: comma-separated host:port pairs research may fetch although they are not public (test pages). */
  TEST_FETCH_HOSTS?: string;
  /** Development only: origin of a test server that stands in for Twelve Data, SEC EDGAR and the House Clerk. */
  TRADE_TEST_ORIGIN?: string;
};

export type Bindings = { DB: D1Database; ASSETS: Fetcher; TASKS: Workflow<TaskParams>; WATCH: Workflow<WatchParams> } & Vars & Secrets;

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
  openRouterKey: string | null;
  tavilyKey: string | null;
  googleApiKey: string | null;
  twelveDataKey: string | null;
  /** Development only: where Trade Lab's providers are faked (tests). Null = the real providers. */
  tradeTestOrigin: string | null;
  adminEmails: string[];
  guardianEmails: string[];
  limits: Limits;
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

  let limits: Limits = LIMITS;
  if (isDev && env.TEST_LIMITS) {
    try {
      limits = mergeLimits(LIMITS, JSON.parse(env.TEST_LIMITS));
    } catch {
      limits = LIMITS;
    }
  }

  return {
    isDev,
    sessionSecret,
    allowedOrigins,
    primaryOrigin: allowedOrigins[0] ?? null,
    turnstile: siteKey && turnstileSecret ? { siteKey, secretKey: turnstileSecret } : null,
    email,
    google: clientId && clientSecret ? { clientId, clientSecret } : null,
    openRouterKey: clean(env.OPENROUTER_API_KEY),
    tavilyKey: clean(env.TAVILY_API_KEY),
    googleApiKey: clean(env.GOOGLE_API_KEY),
    twelveDataKey: clean(env.TWELVE_DATA_API_KEY),
    tradeTestOrigin: isDev ? clean(env.TRADE_TEST_ORIGIN) : null,
    adminEmails: (env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter((email) => email.includes("@")),
    guardianEmails: [...new Set((env.GUARDIAN_EMAILS ?? "").split(",").map((email) => email.trim().toLowerCase()).filter((email) => email.includes("@")))],
    limits,
  };
}
