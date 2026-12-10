-- Email sign-in codes. Only an HMAC of the code is stored; a code is single use.
CREATE TABLE login_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  code_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed_at INTEGER
);
CREATE INDEX login_codes_email ON login_codes(email, created_at);

-- Development only: outgoing email is recorded here so tests can read sign-in codes.
-- Never written when ENVIRONMENT is "production".
CREATE TABLE dev_outbox (
  id TEXT PRIMARY KEY,
  to_email TEXT NOT NULL COLLATE NOCASE,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX dev_outbox_to ON dev_outbox(to_email, created_at);
