-- No sign-in for visitors (owner decision, 11 Dec 2026): each browser is the owner of its data
-- ("guest:<hashed browser cookie>"). Accounts remain only for operators (admins, guardians).
PRAGMA defer_foreign_keys = true;

-- Conversations and messages belong to a browser.
CREATE TABLE conversations_new (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  title TEXT NOT NULL,
  workspace TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
INSERT INTO conversations_new (id, owner, title, workspace, created_at, updated_at)
  SELECT id, 'user:' || user_id, title, workspace, created_at, updated_at FROM conversations;

CREATE TABLE messages_new (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations_new(id) ON DELETE CASCADE,
  owner TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  reply_to TEXT,
  model TEXT,
  mode TEXT,
  status TEXT NOT NULL,
  workspace TEXT,
  context TEXT,
  created_at INTEGER NOT NULL
);
INSERT INTO messages_new (id, conversation_id, owner, role, content, reply_to, model, mode, status, workspace, context, created_at)
  SELECT id, conversation_id, 'user:' || user_id, role, content, reply_to, model, mode, status, workspace, context, created_at FROM messages;

-- Old child first, then old parent. Renaming points messages_new's reference at "conversations".
DROP TABLE messages;
DROP TABLE conversations;
ALTER TABLE conversations_new RENAME TO conversations;
ALTER TABLE messages_new RENAME TO messages;
CREATE INDEX conversations_owner ON conversations(owner, updated_at);
CREATE INDEX messages_conversation ON messages(conversation_id, created_at);

-- Task settings per browser.
CREATE TABLE browser_prefs (
  owner TEXT PRIMARY KEY,
  task_permissions TEXT NOT NULL,
  plan_small_tasks INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
INSERT INTO browser_prefs (owner, task_permissions, plan_small_tasks, updated_at)
  SELECT 'user:' || user_id, task_permissions, plan_small_tasks, updated_at FROM user_prefs;
DROP TABLE user_prefs;

-- When each browser last used Nythra. Data of a browser unseen for 90 days is deleted (daily clean-up).
CREATE TABLE browsers (
  owner TEXT PRIMARY KEY,
  last_seen_at INTEGER NOT NULL
);
