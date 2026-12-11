-- "Report a problem" (footer → /report): security issues, abusive share links, harmful answers, bugs.
-- Read by admins in the admin panel. Belongs to the browser that sent it, so "Delete everything" and
-- the 90-day clean-up remove it like the rest of that browser's data.
CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  kind TEXT NOT NULL,
  url TEXT,
  details TEXT NOT NULL,
  contact TEXT,
  created_at INTEGER NOT NULL,
  handled_at INTEGER
);
CREATE INDEX reports_open ON reports(handled_at, created_at);
