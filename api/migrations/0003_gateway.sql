-- Daily usage per subject ("user:<id>", "guest:<hash>", "ip:<hash>", "global") and kind.
-- Incremented atomically and never past the limit.
CREATE TABLE quota_usage (
  subject TEXT NOT NULL,
  kind TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (subject, kind, day)
);

-- Every paid call (AI, Tavily, email): who, what for, which model, tokens, real cost.
CREATE TABLE ledger (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  day TEXT NOT NULL,
  user_id TEXT,
  subject TEXT NOT NULL,
  feature TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT,
  mode TEXT,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  units INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  generation_id TEXT
);
CREATE INDEX ledger_day ON ledger(day);
CREATE INDEX ledger_user ON ledger(user_id);

-- Global AI spend per UTC day. "reserved" holds estimates of calls still running.
CREATE TABLE budget_days (
  day TEXT PRIMARY KEY,
  spent_usd REAL NOT NULL DEFAULT 0,
  reserved_usd REAL NOT NULL DEFAULT 0
);

-- Switches the admin controls, e.g. "paused".
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Tavily results shared by everyone for 24 hours, keyed by a hash of the normalised request.
CREATE TABLE tavily_cache (
  key TEXT PRIMARY KEY,
  response TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX tavily_cache_expiry ON tavily_cache(expires_at);

-- Tavily credits used per calendar month (UTC).
CREATE TABLE tavily_months (
  month TEXT PRIMARY KEY,
  used INTEGER NOT NULL DEFAULT 0
);
