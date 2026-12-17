-- Recipes: questions a browser asks again and again, kept as templates with {blanks}.
CREATE TABLE recipes (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  title TEXT NOT NULL,
  target TEXT NOT NULL,
  template TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX recipes_owner ON recipes(owner, updated_at);

-- "What Nythra remembers": short notes a browser wrote itself, sent with chat questions while memory is on.
CREATE TABLE memories (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX memories_owner ON memories(owner, created_at);

-- Memory can be switched off for chat without deleting the notes (on unless switched off).
ALTER TABLE browser_prefs ADD COLUMN use_memory INTEGER NOT NULL DEFAULT 1;
