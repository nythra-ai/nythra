-- Phase 06: Research Desk.

-- Research tasks keep their structured report (claims, citations, sources) next to the Markdown result.
ALTER TABLE tasks ADD COLUMN report TEXT;

-- What each step searched, read, turned down or flagged (JSON list), for "How I got this".
ALTER TABLE task_steps ADD COLUMN trail TEXT;

-- Politeness: the last time Nythra fetched a page from a host (at most one request per second per host).
-- Hosts only; nothing about who asked.
CREATE TABLE fetch_hosts (
  host TEXT PRIMARY KEY,
  last_at INTEGER NOT NULL
);

-- robots.txt of each host, kept for a day.
CREATE TABLE robots_cache (
  host TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);
