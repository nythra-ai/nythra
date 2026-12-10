/** Shapes of API responses, shared by the Worker and the web app. */

export type HealthResponse = {
  ok: boolean;
  version: string;
  /** Server time, ISO 8601 (UTC). */
  time: string;
  database: {
    ok: boolean;
    /** Round trip of the check query, in milliseconds. */
    latencyMs: number;
    /** Migrations applied to D1, oldest first. */
    migrations: string[];
    error?: string;
  };
};

export type ApiError = {
  error: string;
};

export type SignInMethod = "email" | "google";

/** The signed-in person, as the web app sees them. */
export type Me = {
  email: string;
  displayName: string | null;
  methods: SignInMethod[];
  createdAt: string;
  /** Can open /app/admin. */
  admin: boolean;
};

export type MeResponse = { user: Me } | { user: null };

/** Which sign-in methods work right now. Missing configuration means "off", never a fake button. */
export type AuthMethodsResponse = {
  email: boolean;
  google: boolean;
  /** Public Turnstile site key; null means email sign-in is unavailable. */
  turnstileSiteKey: string | null;
};

export type EmailStartRequest = { email: string; turnstileToken: string };
export type EmailVerifyRequest = { email: string; code: string };

export type SessionInfo = {
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  userAgent: string | null;
  current: boolean;
};

export type SessionsResponse = { sessions: SessionInfo[] };

/** The word a person types to confirm "Delete all my data". */
export const DELETE_CONFIRMATION = "DELETE";

export type DeleteAccountRequest = { confirm: string };

export type QuotaKind = "messages" | "research" | "uploads" | "shieldChecks" | "designReviews";

export type QuotaMeter = {
  kind: QuotaKind;
  label: string;
  used: number;
  limit: number;
  remaining: number;
};

/** What the app shows everyone: is Nythra paused, which mode it is in, what is left today. */
export type StatusResponse = {
  paused: boolean;
  mode: "normal" | "cheaper" | "low-power";
  signedIn: boolean;
  quotas: QuotaMeter[];
  /** Next 00:00 UTC, ISO 8601. */
  resetsAt: string;
};

export type CostRow = { key: string; calls: number; costUsd: number; tokensIn: number; tokensOut: number };

export type AdminOverview = {
  paused: boolean;
  pausedAt: string | null;
  mode: "normal" | "cheaper" | "low-power";
  budget: { day: string; limitUsd: number; spentUsd: number; reservedUsd: number };
  today: { byFeature: CostRow[]; byModel: CostRow[]; totalUsd: number };
  last30Days: { byFeature: CostRow[]; byModel: CostRow[]; totalUsd: number };
  tavily: { month: string; used: number; limit: number; cacheEntries: number };
  emailsToday: { sent: number; limit: number };
  users: { total: number; activeToday: number; active7Days: number };
};

export type AdminTestAiRequest = { prompt: string };
export type AdminTestAiResponse = {
  text: string;
  model: string;
  mode: "normal" | "cheaper" | "low-power";
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
};

export type AdminTestSearchRequest = { query: string };
export type AdminTestSearchResponse = {
  cached: boolean;
  credits: number;
  results: { title: string; url: string }[];
};
