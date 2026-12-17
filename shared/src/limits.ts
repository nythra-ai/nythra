/**
 * Every quota and budget number in one place. Defaults, not final:
 * the owner still has to confirm them (see CLAUDE.md, "Belum diputuskan").
 */
export const LIMITS = {
  /** Global AI spend per UTC day, in US dollars. */
  aiBudgetUsdPerDay: 2,
  /** Share of the daily budget after which a cheaper model is used. */
  aiCheaperModelAt: 0.8,
  /**
   * Per network (hashed IP), on top of the per-browser limits, so clearing cookies or using many
   * browsers does not multiply the allowance. Sized for a shared office or school network.
   */
  ip: {
    messagesPerDay: 100,
    tasksPerDay: 40,
    researchPerDay: 10,
    uploadsPerDay: 30,
    shieldChecksPerDay: 15,
    visibilityChecksPerDay: 15,
    designReviewsPerDay: 10,
    marketDataPerDay: 60,
  },
  /**
   * Per browser. There are no visitor accounts (owner decision, 11 Dec 2026): everyone uses Nythra
   * without signing in, and each browser (a cookie) owns its data.
   */
  user: {
    messagesPerDay: 30,
    researchPerDay: 5,
    uploadsPerDay: 10,
    activeWatchers: 3,
    shieldChecksPerDay: 5,
    securityWatches: 2,
    designReviewsPerDay: 5,
    /** Background tasks a browser can approve per day, and run at once. */
    tasksPerDay: 20,
    activeTasks: 3,
    /** Visibility Checks per day (a Full Site Check also uses a Shield check). */
    visibilityChecksPerDay: 5,
    /** Trade Lab price loads from Nythra's own market data key (CSV and a visitor's own key are free). */
    marketDataPerDay: 20,
  },
  /**
   * Trade Lab's shared market data key (Twelve Data). Kept under the plan's own limits: the free
   * Basic plan allows 8 requests a minute and 800 a day (checked 15 Dec 2026).
   */
  marketData: {
    providerPerMinute: 8,
    providerPerDay: 780,
    /** How long a price series is reused for everyone, in seconds. */
    cacheIntradaySeconds: 5 * 60,
    cacheDailySeconds: 60 * 60,
  },
  /** Trade Lab's official sources (SEC EDGAR, the House Clerk), read through the server. */
  officialData: {
    /** Requests one browser can make per hour. */
    perBrowserPerHour: 60,
  },
  watchers: {
    /** Pages one watcher may follow (a competitor watcher follows several). */
    maxUrls: 5,
    /** Failed checks in a row before a watcher pauses itself and tells its owner. */
    failuresBeforePause: 3,
    /** Watchers started per cron run (the cron runs every 15 minutes). */
    perDispatch: 5,
    /** "Check now" at most this often per watcher, in minutes. */
    checkNowMinutes: 10,
    /** A check put off (Pause, budget spent) is tried again after this many minutes. */
    retryAfterMinutes: 60,
  },
  tasks: {
    /** Most steps one task may have. */
    maxSteps: 20,
    /** Longest a task may run, from its first step, in minutes. */
    maxMinutes: 60,
    /** Plans (task drafts) one person or network can ask for per hour. */
    plansPerHour: 30,
    /** A browser that has not used Nythra for this many days has all its data deleted (daily clean-up). */
    inactiveDays: 90,
    /** Tasks up to this many steps count as small (a person may let them start without a plan). */
    smallTaskSteps: 3,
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
  library: {
    /** Results one person can keep in the Library. */
    itemsPerBrowser: 50,
    /** Largest saved result, in bytes of JSON (kept small: saving and verifying must fit the Workers free CPU limit). */
    maxItemBytes: 256 * 1024,
  },
  recipes: {
    /** Recipes one browser can keep (the built-in ones do not count). */
    perBrowser: 30,
  },
  memory: {
    /** Notes Nythra can remember for one browser. */
    perBrowser: 30,
  },
  browserLinks: {
    /** How long a code to link another browser stays valid, in minutes. */
    codeMinutes: 10,
    /** Codes one browser can make per hour. */
    codesPerHour: 5,
    /** Codes one browser, or one network, can try per hour (a code has 8 characters from 31). */
    attemptsPerHour: 10,
  },
  guardians: {
    /** Guardian approvals a dangerous action needs. */
    approvalsNeeded: 2,
    /** Wait between the last approval and when the action may run, in hours. */
    timelockHours: 24,
    /** A proposal not approved within this many days expires. */
    expireDays: 7,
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
