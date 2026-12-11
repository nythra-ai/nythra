-- Everything works without an account (owner decision, 11 Dec 2026): watchers, their inbox events,
-- saved results and share links belong to an owner, "user:<id>" or "guest:<hashed guest cookie>".
-- user_id stays (nullable) for account-only things such as email. Tables are rebuilt because
-- SQLite cannot drop NOT NULL in place.
PRAGMA defer_foreign_keys = true;

CREATE TABLE watchers_new (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  user_id TEXT REFERENCES users(id),
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  config TEXT NOT NULL,
  schedule TEXT NOT NULL,
  status TEXT NOT NULL,
  permissions TEXT NOT NULL,
  email_updates INTEGER NOT NULL DEFAULT 1,
  next_run_at INTEGER NOT NULL,
  running_since INTEGER,
  last_run_at INTEGER,
  last_result TEXT,
  failures INTEGER NOT NULL DEFAULT 0,
  task_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
INSERT INTO watchers_new (id, owner, user_id, name, kind, config, schedule, status, permissions, email_updates, next_run_at, running_since, last_run_at, last_result, failures, task_id, created_at, updated_at)
  SELECT id, 'user:' || user_id, user_id, name, kind, config, schedule, status, permissions, email_updates, next_run_at, running_since, last_run_at, last_result, failures, task_id, created_at, updated_at FROM watchers;
-- Snapshots point at watchers: rebuilt alongside, and the old child goes before the old parent,
-- so no foreign key is ever left dangling inside the migration.
CREATE TABLE watcher_snapshots_new (
  watcher_id TEXT NOT NULL REFERENCES watchers_new(id),
  target TEXT NOT NULL,
  content TEXT NOT NULL,
  hash TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  pending TEXT,
  pending_hash TEXT,
  last_error TEXT,
  PRIMARY KEY (watcher_id, target)
);
INSERT INTO watcher_snapshots_new SELECT watcher_id, target, content, hash, fetched_at, pending, pending_hash, last_error FROM watcher_snapshots;
DROP TABLE watcher_snapshots;
DROP TABLE watchers;
-- Renaming also points watcher_snapshots_new's reference at "watchers".
ALTER TABLE watchers_new RENAME TO watchers;
ALTER TABLE watcher_snapshots_new RENAME TO watcher_snapshots;
CREATE INDEX watchers_owner ON watchers(owner);
CREATE INDEX watchers_due ON watchers(status, next_run_at);

CREATE TABLE watcher_events_new (
  id TEXT PRIMARY KEY,
  watcher_id TEXT NOT NULL,
  owner TEXT NOT NULL,
  user_id TEXT REFERENCES users(id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  details TEXT NOT NULL,
  model TEXT,
  cost_usd REAL NOT NULL DEFAULT 0,
  emailed INTEGER NOT NULL DEFAULT 0,
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
INSERT INTO watcher_events_new (id, watcher_id, owner, user_id, kind, title, summary, details, model, cost_usd, emailed, read_at, created_at)
  SELECT id, watcher_id, 'user:' || user_id, user_id, kind, title, summary, details, model, cost_usd, emailed, read_at, created_at FROM watcher_events;
DROP TABLE watcher_events;
ALTER TABLE watcher_events_new RENAME TO watcher_events;
CREATE INDEX watcher_events_owner ON watcher_events(owner, created_at);
CREATE INDEX watcher_events_watcher ON watcher_events(watcher_id, created_at);

CREATE TABLE library_items_new (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  user_id TEXT REFERENCES users(id),
  workspace TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  origin TEXT NOT NULL,
  produced_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  signature TEXT NOT NULL
);
INSERT INTO library_items_new (id, owner, user_id, workspace, kind, title, content, bytes, origin, produced_at, created_at, content_hash, signature)
  SELECT id, 'user:' || user_id, user_id, workspace, kind, title, content, bytes, origin, produced_at, created_at, content_hash, signature FROM library_items;
DROP TABLE library_items;
ALTER TABLE library_items_new RENAME TO library_items;
CREATE INDEX library_items_owner ON library_items(owner, created_at);

CREATE TABLE shares_new (
  token_hash TEXT PRIMARY KEY,
  item_id TEXT NOT NULL UNIQUE,
  owner TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  views INTEGER NOT NULL DEFAULT 0
);
INSERT INTO shares_new (token_hash, item_id, owner, created_at, views) SELECT token_hash, item_id, 'user:' || user_id, created_at, views FROM shares;
DROP TABLE shares;
ALTER TABLE shares_new RENAME TO shares;
CREATE INDEX shares_owner ON shares(owner);
