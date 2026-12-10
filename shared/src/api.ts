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
