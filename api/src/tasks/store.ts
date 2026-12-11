import { DEFAULT_TASK_PERMISSIONS, MODELS, parsePermissions } from "@nythra/shared";
import type {
  TaskDetail,
  TaskEstimate,
  TaskKind,
  ResearchReport,
  TaskPermissions,
  TaskPrefs,
  TaskResource,
  TaskStatus,
  TaskStep,
  TaskStepStatus,
  TaskSummary,
  TrailEntry,
} from "@nythra/shared";
import type { ResearchInput } from "../research/plan";
import type { PlannedStep, TaskInput } from "./plan";

export type TaskRow = {
  id: string;
  owner: string;
  user_id: string | null;
  kind: TaskKind;
  title: string;
  status: TaskStatus;
  input: string;
  sources: string;
  permissions: string;
  estimate: string;
  run: number;
  result: string | null;
  report: string | null;
  error: string | null;
  email_updates: number;
  test_fail_step: number | null;
  created_at: number;
  updated_at: number;
  approved_at: number | null;
  started_at: number | null;
  finished_at: number | null;
};

export type StepRow = {
  task_id: string;
  idx: number;
  title: string;
  detail: string;
  action: PlannedStep["action"];
  resources: string;
  uses_ai: number;
  optional: number;
  instruction: string | null;
  ref: number | null;
  status: TaskStepStatus;
  output: string | null;
  summary: string | null;
  trail: string | null;
  error: string | null;
  model: string | null;
  tokens_in: number;
  tokens_out: number;
  cost_usd: number;
  attempts: number;
  started_at: number | null;
  finished_at: number | null;
};

/** Tasks that are not finished; they count towards the "at once" limit. */
export const ACTIVE_STATUSES: TaskStatus[] = ["waiting", "running"];

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
const LABELS = new Map(Object.values(MODELS).map((model) => [model.id, model.label]));

export function parseInput(row: TaskRow): TaskInput | ResearchInput {
  return JSON.parse(row.input) as TaskInput | ResearchInput;
}

export function parsedPermissions(row: TaskRow): TaskPermissions | null {
  try {
    return parsePermissions(JSON.parse(row.permissions));
  } catch {
    return null;
  }
}

export function plannedStep(row: StepRow): PlannedStep {
  return {
    title: row.title,
    detail: row.detail,
    action: row.action,
    resources: JSON.parse(row.resources) as TaskResource[],
    usesAi: row.uses_ai === 1,
    optional: row.optional === 1,
    instruction: row.instruction,
    ref: row.ref,
  };
}

function toStep(row: StepRow): TaskStep {
  const { ref: _ref, ...plan } = plannedStep(row);
  void _ref;
  return {
    ...plan,
    index: row.idx,
    status: row.status,
    summary: row.summary,
    trail: row.trail ? (JSON.parse(row.trail) as TrailEntry[]) : [],
    error: row.error,
    model: row.model,
    modelLabel: row.model ? (LABELS.get(row.model) ?? row.model) : null,
    tokensIn: row.tokens_in,
    tokensOut: row.tokens_out,
    costUsd: row.cost_usd,
    attempts: row.attempts,
    startedAt: iso(row.started_at),
    finishedAt: iso(row.finished_at),
  };
}

export function toSummary(row: TaskRow, steps: { done: number; total: number }): TaskSummary {
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    status: row.status,
    stepsDone: steps.done,
    stepsTotal: steps.total,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export function toDetail(row: TaskRow, steps: StepRow[]): TaskDetail {
  const done = steps.filter((step) => step.status === "done").length;
  return {
    ...toSummary(row, { done, total: steps.length }),
    steps: steps.map(toStep),
    estimate: JSON.parse(row.estimate) as TaskEstimate,
    permissions: parsedPermissions(row) ?? DEFAULT_TASK_PERMISSIONS,
    sources: JSON.parse(row.sources) as TaskResource[],
    result: row.result,
    report: row.report ? (JSON.parse(row.report) as ResearchReport) : null,
    error: row.error,
    costUsd: Math.round(steps.reduce((sum, step) => sum + step.cost_usd, 0) * 1_000_000) / 1_000_000,
    run: row.run,
    approvedAt: iso(row.approved_at),
    startedAt: iso(row.started_at),
    finishedAt: iso(row.finished_at),
    emailsUpdates: row.email_updates === 1,
  };
}

export async function taskById(db: D1Database, id: string): Promise<TaskRow | null> {
  return db.prepare("SELECT * FROM tasks WHERE id = ?1").bind(id).first<TaskRow>();
}

/** A task, only if it belongs to `owner`. */
export async function ownTask(db: D1Database, owner: string, id: unknown): Promise<TaskRow | null> {
  if (typeof id !== "string" || id.length > 64) return null;
  return db.prepare("SELECT * FROM tasks WHERE id = ?1 AND owner = ?2").bind(id, owner).first<TaskRow>();
}

export async function stepsOf(db: D1Database, taskId: string): Promise<StepRow[]> {
  const { results } = await db.prepare("SELECT * FROM task_steps WHERE task_id = ?1 ORDER BY idx").bind(taskId).all<StepRow>();
  return results;
}

export function insertStepStatements(db: D1Database, taskId: string, steps: PlannedStep[]): D1PreparedStatement[] {
  return steps.map((step, index) =>
    db
      .prepare(
        `INSERT INTO task_steps (task_id, idx, title, detail, action, resources, uses_ai, optional, instruction, ref)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
      )
      .bind(
        taskId,
        index,
        step.title,
        step.detail,
        step.action,
        JSON.stringify(step.resources),
        step.usesAi ? 1 : 0,
        step.optional ? 1 : 0,
        step.instruction,
        step.ref,
      ),
  );
}

export async function activeCount(db: D1Database, owner: string): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM tasks WHERE owner = ?1 AND status IN ('waiting', 'running')")
    .bind(owner)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export const DEFAULT_PREFS: TaskPrefs = {
  permissions: DEFAULT_TASK_PERMISSIONS,
  planSmallTasks: true,
  emailTaskUpdates: true,
};

export async function prefsOf(db: D1Database, userId: string | null): Promise<TaskPrefs> {
  if (!userId) return { ...DEFAULT_PREFS, emailTaskUpdates: false };
  const row = await db
    .prepare("SELECT task_permissions, plan_small_tasks, email_task_updates FROM user_prefs WHERE user_id = ?1")
    .bind(userId)
    .first<{ task_permissions: string; plan_small_tasks: number; email_task_updates: number }>();
  if (!row) return DEFAULT_PREFS;
  let permissions: TaskPermissions | null;
  try {
    permissions = parsePermissions(JSON.parse(row.task_permissions));
  } catch {
    permissions = null;
  }
  return {
    permissions: permissions ?? DEFAULT_TASK_PERMISSIONS,
    planSmallTasks: row.plan_small_tasks === 1,
    emailTaskUpdates: row.email_task_updates === 1,
  };
}

/**
 * Workflow instance id of a task's run. Workflows only accept ids that start with a letter, digit
 * or "_", and task ids are random base64url (they can start with "-"), hence the prefix.
 */
export function instanceId(taskId: string, run: number): string {
  return `task_${taskId}-r${run}`;
}
