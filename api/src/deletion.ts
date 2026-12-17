/**
 * The one registry of everything Nythra stores about someone: a browser's data, and operator accounts.
 *
 * Every phase that adds a table or an R2 prefix holding user data MUST add it here.
 * The end-to-end test fails when a table exists in D1 that is in neither list below.
 */

export type DeletionSubject = {
  userId: string;
  email: string;
  /** HMAC of the email, as used in rate-limit keys. */
  emailKey: string;
};

type Step = { table: string; statement: (db: D1Database, who: DeletionSubject) => D1PreparedStatement };

/**
 * Everything a browser made, keyed by its owner ("guest:<hashed browser cookie>"). There are no visitor
 * accounts: "Delete everything from this browser" and the 90-day inactivity clean-up both use this list.
 */
type BrowserStep = { table: string; statement: (db: D1Database, owner: string) => D1PreparedStatement };

export const BROWSER_DATA_STEPS: BrowserStep[] = [
  // Share links stop working at once, then the saved results go.
  { table: "shares", statement: (db, owner) => db.prepare("DELETE FROM shares WHERE owner = ?1").bind(owner) },
  { table: "library_items", statement: (db, owner) => db.prepare("DELETE FROM library_items WHERE owner = ?1").bind(owner) },
  {
    table: "watcher_snapshots",
    statement: (db, owner) => db.prepare("DELETE FROM watcher_snapshots WHERE watcher_id IN (SELECT id FROM watchers WHERE owner = ?1)").bind(owner),
  },
  { table: "watcher_events", statement: (db, owner) => db.prepare("DELETE FROM watcher_events WHERE owner = ?1").bind(owner) },
  // A check in progress finds its watcher gone and stops.
  { table: "watchers", statement: (db, owner) => db.prepare("DELETE FROM watchers WHERE owner = ?1").bind(owner) },
  // Running tasks see their rows gone at the next step (or within seconds, mid AI call) and stop.
  { table: "task_steps", statement: (db, owner) => db.prepare("DELETE FROM task_steps WHERE task_id IN (SELECT id FROM tasks WHERE owner = ?1)").bind(owner) },
  { table: "tasks", statement: (db, owner) => db.prepare("DELETE FROM tasks WHERE owner = ?1").bind(owner) },
  { table: "messages", statement: (db, owner) => db.prepare("DELETE FROM messages WHERE owner = ?1").bind(owner) },
  { table: "conversations", statement: (db, owner) => db.prepare("DELETE FROM conversations WHERE owner = ?1").bind(owner) },
  { table: "recipes", statement: (db, owner) => db.prepare("DELETE FROM recipes WHERE owner = ?1").bind(owner) },
  { table: "memories", statement: (db, owner) => db.prepare("DELETE FROM memories WHERE owner = ?1").bind(owner) },
  { table: "browser_prefs", statement: (db, owner) => db.prepare("DELETE FROM browser_prefs WHERE owner = ?1").bind(owner) },
  { table: "reports", statement: (db, owner) => db.prepare("DELETE FROM reports WHERE owner = ?1").bind(owner) },
  { table: "browser_link_codes", statement: (db, owner) => db.prepare("DELETE FROM browser_link_codes WHERE owner = ?1").bind(owner) },
  { table: "quota_usage", statement: (db, owner) => db.prepare("DELETE FROM quota_usage WHERE subject = ?1").bind(owner) },
  {
    // instr, not LIKE: D1 rejects LIKE patterns this long ("pattern too complex").
    table: "rate_limits",
    statement: (db, owner) => db.prepare("DELETE FROM rate_limits WHERE instr(key, ?1) > 0").bind(`:${owner}:`),
  },
  {
    // Costs stay (the day's budget must still add up), but no longer point at the browser.
    table: "ledger",
    statement: (db, owner) => db.prepare("UPDATE ledger SET subject = 'deleted' WHERE subject = ?1").bind(owner),
  },
  {
    // A tombstone, not a deletion: costs still arriving from a run that was stopped go on the books as "deleted".
    table: "browsers",
    statement: (db, owner) =>
      db
        .prepare(
          `INSERT INTO browsers (owner, last_seen_at, deleted_at) VALUES (?1, ?2, ?2)
           ON CONFLICT(owner) DO UPDATE SET deleted_at = excluded.deleted_at, last_seen_at = excluded.last_seen_at`,
        )
        .bind(owner, Date.now()),
  },
];

export function browserDeletionStatements(db: D1Database, owner: string): D1PreparedStatement[] {
  return BROWSER_DATA_STEPS.map((step) => step.statement(db, owner));
}

/** Operator accounts (admins and guardians, the only accounts left), deleted in this order (users last). */
export const USER_DATA_STEPS: Step[] = [
  {
    // Guardian records stay (they are the security trail), but no longer name the person.
    table: "guardian_proposals",
    statement: (db, who) =>
      db
        .prepare(
          `UPDATE guardian_proposals SET
             proposed_by = CASE WHEN proposed_by = ?1 THEN 'deleted' ELSE proposed_by END,
             closed_by = CASE WHEN closed_by = ?1 THEN 'deleted' ELSE closed_by END,
             approvals = replace(approvals, ?2, '"deleted"')
           WHERE proposed_by = ?1 OR closed_by = ?1 OR instr(approvals, ?2) > 0`,
        )
        .bind(who.email.toLowerCase(), JSON.stringify(who.email.toLowerCase())),
  },
  { table: "sessions", statement: (db, who) => db.prepare("DELETE FROM sessions WHERE user_id = ?1").bind(who.userId) },
  {
    table: "audit_log",
    statement: (db, who) => db.prepare("DELETE FROM audit_log WHERE user_id = ?1").bind(who.userId),
  },
  {
    table: "login_codes",
    statement: (db, who) => db.prepare("DELETE FROM login_codes WHERE email = ?1").bind(who.email),
  },
  {
    table: "dev_outbox",
    statement: (db, who) => db.prepare("DELETE FROM dev_outbox WHERE to_email = ?1").bind(who.email),
  },
  {
    table: "rate_limits",
    statement: (db, who) =>
      // instr, not LIKE: D1 rejects LIKE patterns this long ("pattern too complex").
      db
        .prepare("DELETE FROM rate_limits WHERE instr(key, ?1) > 0 OR instr(key, ?2) > 0")
        .bind(`:${who.emailKey}:`, `:user:${who.userId}:`),
  },
  {
    table: "quota_usage",
    statement: (db, who) => db.prepare("DELETE FROM quota_usage WHERE subject = ?1").bind(`user:${who.userId}`),
  },
  {
    // Costs stay (the day's budget must still add up), but no longer point at the person.
    table: "ledger",
    statement: (db, who) =>
      db.prepare("UPDATE ledger SET user_id = NULL, subject = 'deleted' WHERE user_id = ?1").bind(who.userId),
  },
  { table: "users", statement: (db, who) => db.prepare("DELETE FROM users WHERE id = ?1").bind(who.userId) },
];

/** Tables that hold no personal data, with the reason. */
export const NO_USER_DATA_TABLES: Record<string, string> = {
  d1_migrations: "Migration bookkeeping.",
  _cf_KV: "D1 internal.",
  _cf_METADATA: "D1 internal.",
  sqlite_sequence: "SQLite internal.",
  budget_days: "Global spend per day; no person in it.",
  settings: "Admin switches such as Pause.",
  tavily_cache: "Shared 24-hour search cache, not linked to anyone.",
  tavily_months: "Global search credit count per month.",
  fetch_hosts: "When a host was last fetched (politeness), not linked to anyone.",
  robots_cache: "Public robots.txt files, not linked to anyone.",
};

/** R2 prefixes holding a person's files. None: File Lab works in the browser and the Library lives in D1. */
export const USER_FILE_PREFIXES: ((who: DeletionSubject) => string)[] = [];

export const USER_DATA_TABLES = [...new Set([...BROWSER_DATA_STEPS.map((step) => step.table), ...USER_DATA_STEPS.map((step) => step.table)])];

export function deletionStatements(db: D1Database, who: DeletionSubject): D1PreparedStatement[] {
  return USER_DATA_STEPS.map((step) => step.statement(db, who));
}

/**
 * Linking a browser to another one: what this browser made so far moves to the shared id, so
 * nothing is lost. Settings and today's counters of the shared id win (they are not moved).
 */
export function browserMergeStatements(db: D1Database, from: string, to: string): D1PreparedStatement[] {
  return ["conversations", "messages", "tasks", "watchers", "watcher_events", "library_items", "shares", "reports", "recipes", "memories"].map((table) =>
    db.prepare(`UPDATE ${table} SET owner = ?2 WHERE owner = ?1`).bind(from, to),
  );
}
