-- Phase 08: Watchers — scheduled checks of pages, news and competitors.

CREATE TABLE watchers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  -- page · news · competitors
  kind TEXT NOT NULL,
  -- What is watched: {"urls":[…],"selector":"…"} or {"topic":"…"}, JSON.
  config TEXT NOT NULL,
  -- daily · weekly
  schedule TEXT NOT NULL,
  -- active · paused · failing (paused by itself after repeated failures)
  status TEXT NOT NULL,
  -- Site permissions the watcher was approved with, JSON.
  permissions TEXT NOT NULL,
  -- Emails on changes (the unsubscribe link in each email is an HMAC of the watcher id; nothing stored).
  email_updates INTEGER NOT NULL DEFAULT 1,
  next_run_at INTEGER NOT NULL,
  -- A run claimed by the dispatcher (so two runs never overlap), and when.
  running_since INTEGER,
  last_run_at INTEGER,
  -- What the last check found, in words: "No change", "Changed", "Put off: …", "Failed: …".
  last_result TEXT,
  failures INTEGER NOT NULL DEFAULT 0,
  -- The task whose approved plan created this watcher.
  task_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX watchers_user ON watchers(user_id);
CREATE INDEX watchers_due ON watchers(status, next_run_at);

-- The last normalized text (or list of seen articles) per watched target.
CREATE TABLE watcher_snapshots (
  watcher_id TEXT NOT NULL REFERENCES watchers(id),
  -- A URL, or "news" for a news watcher.
  target TEXT NOT NULL,
  content TEXT NOT NULL,
  hash TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  -- A newer reading, kept until the run that read it has reported (so a failed run loses nothing).
  pending TEXT,
  pending_hash TEXT,
  -- What the last check of this target found: ok, or why it failed.
  last_error TEXT,
  PRIMARY KEY (watcher_id, target)
);

-- The inbox: what watchers found, and when they stopped or were put off.
CREATE TABLE watcher_events (
  id TEXT PRIMARY KEY,
  watcher_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  -- change · paused · failed
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  -- Lines added and removed per target, and the sources, JSON.
  details TEXT NOT NULL,
  model TEXT,
  cost_usd REAL NOT NULL DEFAULT 0,
  emailed INTEGER NOT NULL DEFAULT 0,
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX watcher_events_user ON watcher_events(user_id, created_at);
CREATE INDEX watcher_events_watcher ON watcher_events(watcher_id, created_at);
