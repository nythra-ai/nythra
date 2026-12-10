-- Phase 05: background tasks with an approved plan, checkpoints and a work trail.

-- One task. Owner is "user:<id>" or "guest:<hashed guest cookie>".
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  user_id TEXT REFERENCES users(id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  -- proposed → waiting → running → done | failed | cancelled
  status TEXT NOT NULL,
  -- Material the task works on (a snapshot taken when the plan was made), JSON.
  input TEXT NOT NULL,
  -- Sources shown on the plan card, JSON.
  sources TEXT NOT NULL,
  permissions TEXT NOT NULL,
  estimate TEXT NOT NULL,
  -- Each approval or resume is a new run (and a new Workflow instance: "<id>-r<run>").
  run INTEGER NOT NULL DEFAULT 0,
  result TEXT,
  error TEXT,
  email_updates INTEGER NOT NULL DEFAULT 0,
  -- Development only: fail the first run at this step (1-based), to test Resume.
  test_fail_step INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  approved_at INTEGER,
  started_at INTEGER,
  finished_at INTEGER
);
CREATE INDEX tasks_owner ON tasks(owner, updated_at);
CREATE INDEX tasks_user ON tasks(user_id);
CREATE INDEX tasks_status ON tasks(status);

-- The steps of a task's plan, with each step's checkpoint (output) and trail (model, time, cost).
CREATE TABLE task_steps (
  task_id TEXT NOT NULL REFERENCES tasks(id),
  idx INTEGER NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  action TEXT NOT NULL,
  resources TEXT NOT NULL,
  uses_ai INTEGER NOT NULL,
  optional INTEGER NOT NULL,
  instruction TEXT,
  -- Which part or link of the task's input this step works on.
  ref INTEGER,
  -- pending · running · done · failed · blocked · cancelled
  status TEXT NOT NULL DEFAULT 'pending',
  output TEXT,
  summary TEXT,
  error TEXT,
  model TEXT,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER,
  finished_at INTEGER,
  PRIMARY KEY (task_id, idx)
);

-- A signed-in person's defaults for new tasks.
CREATE TABLE user_prefs (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  task_permissions TEXT NOT NULL,
  plan_small_tasks INTEGER NOT NULL DEFAULT 1,
  email_task_updates INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
