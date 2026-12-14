-- Link codes: a browser makes a short code, another browser enters it within ten minutes and from
-- then on both use the same id (and so the same data). Only a keyed hash of the code is stored, and
-- the first browser's id is kept encrypted until the code is used or expires.
CREATE TABLE browser_link_codes (
  code_hash TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  cookie TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX browser_link_codes_owner ON browser_link_codes (owner);
