/**
 * Background tasks (phase 05): a plan the person approves, steps that run one by one in a
 * Cloudflare Workflow, checkpoints, a work trail and permissions. Shared by the API and the web app.
 */

export type TaskStatus = "proposed" | "waiting" | "running" | "done" | "failed" | "cancelled";
export type TaskStepStatus = "pending" | "running" | "done" | "failed" | "blocked" | "cancelled";
export type TaskKind = "summarize-conversation" | "research" | "watcher";

/** What a step reads. Permissions are checked against these before the step runs. */
export type TaskResource =
  | { kind: "conversation"; title: string }
  | { kind: "site"; url: string; host: string }
  /** A web search, and the pages its results lead to (each page is checked again before it is read). */
  | { kind: "web"; query: string };

export type TaskPermissions = {
  /** Only these sites may be read (empty: any site that is not blocked). Host names, subdomains included. */
  allowedSites: string[];
  /** These sites are never read. */
  blockedSites: string[];
  /** Use only the person's own material (their files and conversations), never the web. */
  onlyMyFiles: boolean;
};

export const DEFAULT_TASK_PERMISSIONS: TaskPermissions = { allowedSites: [], blockedSites: [], onlyMyFiles: false };

export type TaskStepAction =
  | "summarize-part"
  | "check-link"
  | "final-summary"
  | "search"
  | "read-sources"
  | "select-passages"
  | "write-report"
  | "fact-check"
  | "watch-snapshot"
  | "watch-news"
  | "watch-health"
  | "watch-deps"
  | "watch-briefing"
  | "watch-activate";

/** One line of a step's work trail: what was searched, read, turned down or flagged. */
export type TrailEntry =
  | { kind: "search"; query: string; results: number; cached: boolean }
  | { kind: "read"; url: string; title: string | null; chars: number }
  | { kind: "rejected"; url: string; reason: string }
  | { kind: "flagged"; url: string; finding: string; excerpt: string }
  | { kind: "note"; text: string };

/** A source a research report cites. */
export type ReportSource = {
  id: number;
  url: string;
  title: string;
  accessedAt: string;
  publishedAt: string | null;
};

export type ReportClaim = {
  text: string;
  /** Sources the report cites for this claim. */
  sources: number[];
  /** Found in the text of a cited source (checked by Nythra, not by asking the model). */
  verified: boolean;
  /** The source and the words in it that support the claim, when verified. */
  evidence: { source: number; excerpt: string } | null;
};

export type ResearchReport = {
  question: string;
  title: string;
  summary: string;
  sections: { heading: string; claims: ReportClaim[] }[];
  sources: ReportSource[];
  verifiedCount: number;
  unconfirmedCount: number;
};

export type PlanStep = {
  title: string;
  detail: string;
  action: TaskStepAction;
  resources: TaskResource[];
  /** Uses a model (and so costs money). */
  usesAi: boolean;
  /** Can be removed in Edit. */
  optional: boolean;
  /** AI steps: what the model is asked to do; editable before approval. */
  instruction: string | null;
};

export type TaskEstimate = {
  aiCalls: number;
  /** Likely cost in US dollars, and the most it can cost (every answer at full length). */
  costUsd: number;
  maxCostUsd: number;
  /** Units of the person's daily task quota used by approving. */
  quota: number;
  /** Research: web searches and pages at most. */
  searches?: number;
  pages?: number;
  /** Research: what making the plan itself cost (already spent). */
  planCostUsd?: number;
  /** Watchers: the most one later check can cost (AI only runs when something changed). */
  perCheckUsd?: number;
};

export type TaskStep = PlanStep & {
  index: number;
  status: TaskStepStatus;
  /** Short result, shown in the trail (the full output stays on the server). */
  summary: string | null;
  trail: TrailEntry[];
  error: string | null;
  model: string | null;
  modelLabel: string | null;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  attempts: number;
  startedAt: string | null;
  finishedAt: string | null;
};

export type TaskSummary = {
  id: string;
  title: string;
  kind: TaskKind;
  status: TaskStatus;
  stepsDone: number;
  stepsTotal: number;
  createdAt: string;
  updatedAt: string;
};

export type TaskDetail = TaskSummary & {
  steps: TaskStep[];
  estimate: TaskEstimate;
  permissions: TaskPermissions;
  /** Material the task uses, for the plan card. */
  sources: TaskResource[];
  result: string | null;
  /** Research tasks: the structured report (claims, citations, sources). */
  report: ResearchReport | null;
  error: string | null;
  costUsd: number;
  run: number;
  approvedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  /** Email when it finishes (signed-in people with email updates on). */
  emailsUpdates: boolean;
};

export type TasksResponse = { tasks: TaskSummary[] };
export type TaskResponse = { task: TaskDetail };

export type CreateTaskRequest = {
  kind: TaskKind;
  /** Research: the question. */
  question?: string;
  /** Watchers: what to watch. */
  watcher?: import("./watchers").CreateWatcherRequest;
  /** Signed in: a stored conversation. */
  conversationId?: string;
  /** Guests: the conversation from their tab. */
  history?: { role: "user" | "assistant"; content: string }[];
  /** Start at once without showing the plan: only for small tasks, and only if the person's settings allow it. */
  start?: boolean;
};

export type EditTaskRequest = {
  /** Indexes of the plan's steps to keep, in order (only optional steps can be left out). */
  keep?: number[];
  /** New instructions for AI steps, by index. */
  instructions?: Record<string, string>;
  permissions?: TaskPermissions;
};

export type TaskPrefs = {
  permissions: TaskPermissions;
  /** Small tasks also wait for a plan approval. Big tasks always do. */
  planSmallTasks: boolean;
};

export const TASK_TEXT_LIMITS = {
  instructionChars: 600,
  sitesPerList: 30,
  siteChars: 253,
  /** Characters of conversation in one summarized part. */
  partChars: 6000,
  /** Characters of conversation a task reads at most (the most recent ones). */
  conversationChars: 60000,
  /** Links checked at most per task. */
  links: 5,
  /** Characters of a research question. */
  questionChars: 500,
} as const;

/** "Example.com", "https://www.example.com/x" → "www.example.com"; null if it is not a host name. */
export function normalizeHost(value: string): string | null {
  let text = value.trim().toLowerCase();
  if (!text) return null;
  text = text.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").replace(/\.$/, "");
  if (text.length > TASK_TEXT_LIMITS.siteChars) return null;
  if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(text)) return null;
  return text;
}

/** True if `host` is `site` or one of its subdomains. */
export function hostMatches(host: string, site: string): boolean {
  return host === site || host.endsWith(`.${site}`);
}

export type PermissionVerdict = { ok: true } | { ok: false; reason: string };

/** Whether a step may read its resources. Anything unclear is a no (fail closed). */
export function checkResources(resources: TaskResource[], permissions: TaskPermissions): PermissionVerdict {
  for (const resource of resources) {
    if (resource.kind === "conversation") continue;
    if (resource.kind === "web") {
      if (permissions.onlyMyFiles) return { ok: false, reason: "Blocked by your permissions: \"Only my files\" is on, so the web is not searched." };
      continue;
    }
    if (resource.kind !== "site") return { ok: false, reason: "This step reads something Nythra cannot check." };
    const host = normalizeHost(resource.host);
    if (!host) return { ok: false, reason: "This step reads an address that is not a valid site." };
    if (permissions.onlyMyFiles) {
      return { ok: false, reason: `Blocked by your permissions: "Only my files" is on, so ${host} is not read.` };
    }
    const blocked = permissions.blockedSites.find((site) => hostMatches(host, site));
    if (blocked) return { ok: false, reason: `Blocked by your permissions: ${blocked} is on your blocked list.` };
    if (permissions.allowedSites.length > 0 && !permissions.allowedSites.some((site) => hostMatches(host, site))) {
      return { ok: false, reason: `Blocked by your permissions: ${host} is not on your allowed list.` };
    }
  }
  return { ok: true };
}

/** Cleans a permissions object from a request; null if it is not valid. */
export function parsePermissions(value: unknown): TaskPermissions | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as { allowedSites?: unknown; blockedSites?: unknown; onlyMyFiles?: unknown };
  const list = (input: unknown): string[] | null => {
    if (!Array.isArray(input) || input.length > TASK_TEXT_LIMITS.sitesPerList) return null;
    const hosts: string[] = [];
    for (const item of input) {
      if (typeof item !== "string") return null;
      const host = normalizeHost(item);
      if (!host) return null;
      if (!hosts.includes(host)) hosts.push(host);
    }
    return hosts;
  };
  const allowedSites = list(raw.allowedSites);
  const blockedSites = list(raw.blockedSites);
  if (!allowedSites || !blockedSites || typeof raw.onlyMyFiles !== "boolean") return null;
  return { allowedSites, blockedSites, onlyMyFiles: raw.onlyMyFiles };
}

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  proposed: "Needs approval",
  waiting: "Waiting",
  running: "Running",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};
