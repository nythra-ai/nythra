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

export type QuotaKind = "messages" | "research" | "uploads" | "shieldChecks" | "designReviews" | "tasks" | "visibilityChecks" | "marketData";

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

export type WorkspaceState = { id: string; name: string; state: "operational" | "degraded" | "unavailable"; note: string | null };
export type Incident = { kind: "paused" | "low-power"; title: string; start: string; end: string | null };

/** The public status page: real state of the system, no personal data. */
export type PublicStatusResponse = {
  api: { ok: boolean; version: string; databaseMs: number | null };
  paused: boolean;
  pausedSince: string | null;
  mode: "normal" | "cheaper" | "low-power";
  workspaces: WorkspaceState[];
  incidents: Incident[];
  checkedAt: string;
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

/* Chat (phase 04) */

/** Material a workspace hands to the chat, e.g. a finding for "Ask Nythra how to fix this". */
export type ChatContext = {
  title: string;
  items: { label: string; body: string }[];
};

export const CHAT_LIMITS = {
  /** Longest message a person can send, in characters. */
  messageChars: 8000,
  /** Largest attached context, in characters (all items together). */
  contextChars: 12000,
  /** All history a guest may send, in characters. */
  guestHistoryChars: 60000,
  /** Messages of history sent to the model (older ones are left out). */
  historyMessages: 24,
  /** Longest answer, in tokens. */
  answerTokens: 1200,
  /** Longest conversation title. */
  titleChars: 80,
} as const;

/** A guest's conversation lives only in their browser tab, so they send it along. */
export type GuestTurn = { role: "user" | "assistant"; content: string; context?: ChatContext | null };

export type ChatRequest = {
  /** Signed-in: continue this conversation (omit to start a new one). */
  conversationId?: string;
  /** The new message. Omit when regenerating. */
  message?: string;
  /** Signed-in: answer this user message again, as a new version. */
  regenerateOf?: string;
  /** Guests: the conversation so far, oldest first. Guests regenerate by resending it without the last answer. */
  history?: GuestTurn[];
  workspace?: string | null;
  context?: ChatContext | null;
};

export type ChatStreamEvent =
  | {
      type: "start";
      conversationId: string | null;
      userMessageId: string | null;
      assistantMessageId: string | null;
      model: string;
      modelLabel: string;
      mode: "normal" | "cheaper" | "low-power";
      /** How many notes from "What Nythra remembers" went with this question (0 when memory is off). */
      memories?: number;
    }
  | { type: "delta"; text: string }
  | {
      type: "done";
      status: "complete" | "stopped" | "error";
      model: string;
      modelLabel: string;
      mode: "normal" | "cheaper" | "low-power";
    }
  | { type: "error"; message: string };

export type ConversationSummary = { id: string; title: string; workspace: string | null; updatedAt: string };
export type ConversationsResponse = { conversations: ConversationSummary[] };

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Assistant messages: the user message they answer (several versions share one). */
  replyTo: string | null;
  model: string | null;
  modelLabel: string | null;
  mode: "normal" | "cheaper" | "low-power" | null;
  status: "complete" | "streaming" | "stopped" | "error";
  context: ChatContext | null;
  workspace: string | null;
  createdAt: string;
};

export type ConversationResponse = { conversation: ConversationSummary; messages: ChatMessage[] };
