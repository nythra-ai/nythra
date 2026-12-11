-- Phase 12: Library + share, guardians + timelock.

-- Results a person saved. Content is the result exactly as Nythra produced it (JSON).
-- content_hash + signature let a share page prove the content is unchanged ("Unedited · verified").
CREATE TABLE library_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  workspace TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  -- 'server': sealed by the Worker when it produced the result; 'browser': computed in the owner's browser.
  origin TEXT NOT NULL,
  produced_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  signature TEXT NOT NULL
);
CREATE INDEX library_items_user ON library_items(user_id, created_at);

-- One public link per item. Only a hash of the link's token is stored; the link is shown once.
CREATE TABLE shares (
  token_hash TEXT PRIMARY KEY,
  item_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  views INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX shares_user ON shares(user_id);

-- Dangerous admin actions: propose → 2 of 3 guardians approve → 24-hour timelock → execute.
CREATE TABLE guardian_proposals (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  -- JSON; secrets inside are encrypted and never shown again.
  params TEXT NOT NULL,
  -- Readable description without secrets.
  summary TEXT NOT NULL,
  proposed_by TEXT NOT NULL,
  -- JSON list of { email, at }.
  approvals TEXT NOT NULL DEFAULT '[]',
  -- pending → approved → executed, or cancelled / expired.
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  approved_at INTEGER,
  unlock_at INTEGER,
  closed_at INTEGER,
  closed_by TEXT,
  -- What happened when it ran (or why it closed).
  result TEXT
);
CREATE INDEX guardian_proposals_status ON guardian_proposals(status, created_at);
