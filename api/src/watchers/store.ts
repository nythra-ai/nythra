import type { WatcherConfig, WatcherEvent, WatcherKind, WatcherSchedule, WatcherStatus, WatcherSummary } from "@nythra/shared";
import { hmacHex } from "../lib/crypto";

export type WatcherRow = {
  id: string;
  /** "user:<id>" or "guest:<hashed cookie>". */
  owner: string;
  /** Set for accounts only (email). */
  user_id: string | null;
  name: string;
  kind: WatcherKind;
  config: string;
  schedule: WatcherSchedule;
  status: WatcherStatus;
  permissions: string;
  email_updates: number;
  next_run_at: number;
  running_since: number | null;
  last_run_at: number | null;
  last_result: string | null;
  failures: number;
  task_id: string | null;
  created_at: number;
  updated_at: number;
};

export type SnapshotRow = {
  watcher_id: string;
  target: string;
  content: string;
  hash: string;
  fetched_at: number;
  pending: string | null;
  pending_hash: string | null;
  last_error: string | null;
};

export type EventRow = {
  id: string;
  watcher_id: string;
  owner: string;
  user_id: string | null;
  kind: WatcherEvent["kind"];
  title: string;
  summary: string | null;
  details: string;
  model: string | null;
  cost_usd: number;
  emailed: number;
  read_at: number | null;
  created_at: number;
};

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

export function toSummary(row: WatcherRow): WatcherSummary {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    schedule: row.schedule,
    status: row.status,
    config: JSON.parse(row.config) as WatcherConfig,
    emailUpdates: row.email_updates === 1,
    lastRunAt: iso(row.last_run_at),
    nextRunAt: new Date(row.next_run_at).toISOString(),
    lastResult: row.last_result,
    failures: row.failures,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function toEvent(row: EventRow & { watcher_name?: string | null }): WatcherEvent {
  return {
    id: row.id,
    watcherId: row.watcher_id,
    watcherName: row.watcher_name ?? "Deleted watcher",
    kind: row.kind,
    title: row.title,
    summary: row.summary,
    details: JSON.parse(row.details) as WatcherEvent["details"],
    createdAt: new Date(row.created_at).toISOString(),
    readAt: iso(row.read_at),
  };
}

/** The unsubscribe token in a watcher's emails: an HMAC of its id, so nothing has to be stored. */
export function unsubscribeToken(secret: string, watcherId: string): Promise<string> {
  return hmacHex(secret, `watcher-unsubscribe:${watcherId}`);
}

export function targetsOf(config: WatcherConfig): string[] {
  if ("topic" in config) return ["news"];
  if ("site" in config) return [config.site];
  if ("packages" in config) return ["dependencies"];
  if ("topics" in config) return config.topics.map((topic) => `topic:${topic}`);
  return config.urls;
}

export async function activeWatcherCount(db: D1Database, owner: string): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM watchers WHERE owner = ?1 AND status = 'active'").bind(owner).first<{ n: number }>();
  return row?.n ?? 0;
}
