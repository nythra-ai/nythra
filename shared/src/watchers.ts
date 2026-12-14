/** Watchers (phase 08): scheduled checks of pages, news and competitors. Shared by the API and the web app. */

export type WatcherKind = "page" | "news" | "competitors" | "site-health" | "dependencies";
export type WatcherSchedule = "daily" | "weekly";
export type WatcherStatus = "active" | "paused" | "failing";

export const WATCHER_KIND_LABELS: Record<WatcherKind, string> = {
  page: "A page",
  news: "News on a topic",
  competitors: "Competitors' pages",
  "site-health": "A site's health (SEO and security)",
  dependencies: "Dependencies (new vulnerabilities)",
};

/** Kinds checked without any AI model: they keep running when the AI budget is spent. */
export const WATCHER_KINDS_WITHOUT_AI: WatcherKind[] = ["site-health", "dependencies"];

export type WatchedPackage = { name: string; version: string };

/** Most packages one Security Watch follows (one OSV.dev batch request per check). */
export const WATCHED_PACKAGES_MAX = 500;

export type WatcherConfig =
  | { urls: string[]; selector: string | null }
  | { topic: string }
  | { site: string }
  | { packages: WatchedPackage[]; source: string };

export type WatcherSummary = {
  id: string;
  name: string;
  kind: WatcherKind;
  schedule: WatcherSchedule;
  status: WatcherStatus;
  config: WatcherConfig;
  emailUpdates: boolean;
  lastRunAt: string | null;
  nextRunAt: string;
  /** What the last check found, in words. */
  lastResult: string | null;
  failures: number;
  createdAt: string;
};

export type WatcherTargetChange = { target: string; added: string[]; removed: string[] };

export type WatcherEvent = {
  id: string;
  watcherId: string;
  watcherName: string;
  kind: "change" | "paused" | "failed";
  title: string;
  summary: string | null;
  details: { changes: WatcherTargetChange[]; articles: { url: string; title: string }[]; sources: string[]; reason?: string };
  createdAt: string;
  readAt: string | null;
};

export type WatchersResponse = { watchers: WatcherSummary[]; limit: number };
export type WatcherResponse = { watcher: WatcherSummary; events: WatcherEvent[] };
export type InboxResponse = { events: WatcherEvent[]; unread: number };

export type CreateWatcherRequest = {
  kind: WatcherKind;
  name?: string;
  urls?: string[];
  selector?: string;
  topic?: string;
  /** site-health: the page to check. */
  site?: string;
  /** dependencies: the packages to follow, and where they came from (a file name or a repository). */
  packages?: WatchedPackage[];
  source?: string;
  schedule: WatcherSchedule;
};
