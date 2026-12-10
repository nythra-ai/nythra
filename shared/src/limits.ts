/**
 * Every quota and budget number in one place. Defaults, not final:
 * the owner still has to confirm them (see CLAUDE.md, "Belum diputuskan").
 */
export const LIMITS = {
  /** Global AI spend per UTC day, in US dollars. */
  aiBudgetUsdPerDay: 2,
  /** Share of the daily budget after which a cheaper model is used. */
  aiCheaperModelAt: 0.8,
  guest: {
    messagesPerDay: 5,
  },
  /**
   * Per network (hashed IP), on top of the per-person limits, so clearing cookies or making
   * many accounts does not multiply the allowance.
   */
  ip: {
    guestMessagesPerDay: 5,
    messagesPerDay: 100,
  },
  user: {
    messagesPerDay: 30,
    researchPerDay: 5,
    uploadsPerDay: 10,
    activeWatchers: 3,
    shieldChecksPerDay: 5,
    securityWatches: 2,
    designReviewsPerDay: 5,
  },
  auth: {
    /** How long a sign-in session lasts, in days. */
    sessionDays: 30,
    /** How long an email sign-in code stays valid, in minutes. */
    codeTtlMinutes: 10,
    /** Wrong or right, a code can be tried this many times. */
    codeMaxAttempts: 5,
    /** Sign-in codes one email address can receive per hour. */
    codesPerEmailPerHour: 5,
    /** Sign-in codes one IP address can request per hour. */
    codesPerIpPerHour: 20,
    /** Code checks one IP address can make per hour. */
    verifiesPerIpPerHour: 40,
    /** Google sign-in attempts one IP address can start per hour. */
    googleStartsPerIpPerHour: 30,
  },
  /** Largest file File Lab accepts, in bytes. */
  maxFileBytes: 10 * 1024 * 1024,
  /** Tavily credits per month, kept under the free 1,000 (basic search = 1, advanced = 2). */
  tavilySearchesPerMonth: 900,
  /** Emails sent through Resend per UTC day, kept under the free 100. */
  emailsPerDay: 90,
  /** How long a Tavily result is reused, in seconds. */
  tavilyCacheSeconds: 24 * 60 * 60,
} as const;
