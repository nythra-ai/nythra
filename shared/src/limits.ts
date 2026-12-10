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
  user: {
    messagesPerDay: 30,
    researchPerDay: 5,
    uploadsPerDay: 10,
    activeWatchers: 3,
    shieldChecksPerDay: 5,
    securityWatches: 2,
    designReviewsPerDay: 5,
  },
  /** Largest file File Lab accepts, in bytes. */
  maxFileBytes: 10 * 1024 * 1024,
  /** Tavily searches per month, kept under the free 1,000. */
  tavilySearchesPerMonth: 900,
  /** How long a Tavily result is reused, in seconds. */
  tavilyCacheSeconds: 24 * 60 * 60,
} as const;
