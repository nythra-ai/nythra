import { Hono } from "hono";
import type { Context } from "hono";
import { parsePermissions } from "@nythra/shared";
import type { EditTaskRequest, QuotaKind, TaskPrefs, TaskResource, TaskResponse, TasksResponse } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { randomToken } from "../lib/crypto";
import { GateError, admit, gateOf, requesterOf } from "../lib/gateway";
import { fail, readJson } from "../lib/http";
import { quotaChecks, refundQuota } from "../lib/quota";
import type { QuotaCheck } from "../lib/quota";
import { hitRateLimit } from "../lib/rate-limit";
import { utcDay } from "../lib/time";
import { applyPlanEdit, estimatePlan, isSmallTask, summarizePlan } from "../tasks/plan";
import type { Plan, PlannedStep, TaskInput, Turn } from "../tasks/plan";
import { cleanQuestion, estimateResearch, proposeSubQuestions, researchSteps } from "../research/plan";
import { parseWatcherRequest } from "../watchers/config";
import { watcherEstimate, watcherSources, watcherSteps } from "../watchers/setup";
import { activeWatcherCount } from "../watchers/store";
import type { ResearchInput, SubQuestion } from "../research/plan";
import {
  insertStepStatements,
  instanceId,
  ownTask,
  parseInput,
  plannedStep,
  prefsOf,
  stepsOf,
  toDetail,
  toSummary,
} from "../tasks/store";
import type { TaskRow } from "../tasks/store";
import { historyFromRows, messagesOf, ownConversation, parseGuestHistory, titleFrom } from "./chat";

export const tasks = new Hono<AppEnv>();

const HOUR_MS = 60 * 60 * 1000;
/** A run that has not moved for this long is checked with Cloudflare, in case it died. */
const STALE_MS = 5 * 60 * 1000;

/** Whose tasks: "user:<id>", or "guest:<hashed guest cookie>". Null without either. */
async function ownerOf(c: Context<AppEnv>): Promise<{ owner: string; userId: string | null } | null> {
  const requester = await requesterOf(c);
  if (requester.kind === "user") return { owner: `user:${requester.userId}`, userId: requester.userId };
  return requester.guestKey ? { owner: `guest:${requester.guestKey}`, userId: null } : null;
}

const NO_OWNER = "Nythra could not tell who you are. Reload the page (cookies must be on) and try again.";

function activeLimit(c: Context<AppEnv>, userId: string | null) {
  const { limits } = c.var.config;
  return userId ? limits.user.activeTasks : limits.guest.activeTasks;
}

async function detail(c: Context<AppEnv>, task: TaskRow) {
  return c.json<TaskResponse>({ task: toDetail(task, await stepsOf(c.env.DB, task.id)) });
}

/**
 * A run that stopped moving: ask Cloudflare whether its Workflow is still alive. If it died
 * (or never started), the task is marked failed, so it can be resumed.
 */
async function checkStale(c: Context<AppEnv>, task: TaskRow): Promise<TaskRow> {
  if ((task.status !== "running" && task.status !== "waiting") || Date.now() - task.updated_at < STALE_MS) return task;
  let alive: boolean;
  try {
    const { status } = await (await c.env.TASKS.get(instanceId(task.id, task.run))).status();
    alive = ["queued", "running", "waiting", "paused", "waitingForPause"].includes(status);
  } catch {
    alive = false;
  }
  if (alive) return task;
  const now = Date.now();
  const message = "The task stopped unexpectedly. You can resume it from the step where it stopped.";
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE tasks SET status = 'failed', error = ?1, finished_at = ?2, updated_at = ?2 WHERE id = ?3 AND run = ?4 AND status IN ('waiting', 'running')",
    ).bind(message, now, task.id, task.run),
    c.env.DB.prepare("UPDATE task_steps SET status = 'failed', error = 'Interrupted.', finished_at = ?1 WHERE task_id = ?2 AND status = 'running'").bind(now, task.id),
  ]);
  return { ...task, status: "failed", error: message, finished_at: now, updated_at: now };
}

/** Starts a new run of a task: a new Workflow instance. On failure the task is marked failed. */
async function startRun(c: Context<AppEnv>, taskId: string, run: number): Promise<boolean> {
  try {
    await c.env.TASKS.create({ id: instanceId(taskId, run), params: { taskId, run } });
    return true;
  } catch (error) {
    console.error("Workflow could not be created", error);
    const now = Date.now();
    await c.env.DB.prepare(
      "UPDATE tasks SET status = 'failed', error = 'The task could not be started. Please try again.', finished_at = ?1, updated_at = ?1 WHERE id = ?2 AND run = ?3",
    )
      .bind(now, taskId, run)
      .run();
    return false;
  }
}

/**
 * Approve: the only way a task's steps start. Checks Pause, the "at once" limit and the daily
 * task quota, then moves the plan from proposed to waiting in one conditional update.
 */
async function approve(c: Context<AppEnv>, task: TaskRow, userId: string | null): Promise<Response | null> {
  const { config } = c.var;
  if (!config.openRouterKey) return fail(c, 503, "AI is not available right now, so tasks cannot run.");
  const limit = activeLimit(c, userId);
  const gate = await gateOf(c);
  let checks: QuotaCheck[];
  try {
    checks = await admit(gate, quotaKindOf(task));
  } catch (error) {
    if (error instanceof GateError) return fail(c, error.status, error.message);
    throw error;
  }
  const now = Date.now();
  const update = await c.env.DB.prepare(
    `UPDATE tasks SET status = 'waiting', run = run + 1, approved_at = ?1, updated_at = ?1, error = NULL
     WHERE id = ?2 AND owner = ?3 AND status = 'proposed'
       AND (SELECT COUNT(*) FROM tasks WHERE owner = ?3 AND status IN ('waiting', 'running')) < ?4`,
  )
    .bind(now, task.id, task.owner, limit)
    .run();
  if (!update.meta.changes) {
    await refundQuota(c.env.DB, quotaKindOf(task), checks, utcDay());
    const current = await ownTask(c.env.DB, task.owner, task.id);
    if (current?.status !== "proposed") return fail(c, 409, "This plan was already approved or cancelled.");
    return fail(c, 429, `You can run ${limit} ${limit === 1 ? "task" : "tasks"} at once. Wait for one to finish, or cancel it.`);
  }
  if (!(await startRun(c, task.id, task.run + 1))) {
    await refundQuota(c.env.DB, quotaKindOf(task), checks, utcDay());
    return fail(c, 503, "The task could not be started. Please try again.");
  }
  return null;
}

/** Each kind of task draws on its own daily allowance. */
function quotaKindOf(task: TaskRow): QuotaKind {
  return task.kind === "research" ? "research" : "tasks";
}

/* ---------- plan ---------- */

tasks.post("/tasks", async (c) => {
  const body = await readJson(c);
  if (!body) return fail(c, 400, "Send a JSON body.");
  if (body.kind !== "summarize-conversation" && body.kind !== "research" && body.kind !== "watcher") return fail(c, 400, "Unknown kind of task.");
  const who = await ownerOf(c);
  if (!who) return fail(c, 400, NO_OWNER);
  const { config } = c.var;
  const db = c.env.DB;

  // Research is not open to guests (their research allowance is 0 in the configuration).
  if (body.kind === "research") {
    const [own] = quotaChecks(await requesterOf(c), "research", config.limits);
    if (!own || own.limit <= 0) return fail(c, 403, "Sign in to use Research Desk.");
  }

  const perOwner = await hitRateLimit(db, "task-plan", who.owner, config.limits.tasks.plansPerHour, HOUR_MS);
  const perIp = await hitRateLimit(db, "task-plan-ip", c.var.ipKey, config.limits.tasks.plansPerHour * 2, HOUR_MS);
  if (!perOwner.allowed || !perIp.allowed) return fail(c, 429, "Too many plans in the last hour. Please wait a little.");

  if (body.kind === "research") return createResearch(c, who, body);
  if (body.kind === "watcher") return createWatcher(c, who, body);

  let title: string;
  let turns: Turn[];
  if (who.userId) {
    const conversation = await ownConversation(db, who.userId, body.conversationId);
    if (!conversation) return fail(c, 404, "That conversation was not found.");
    title = conversation.title;
    turns = historyFromRows(await messagesOf(db, conversation.id));
  } else {
    const history = parseGuestHistory(body.history);
    if (history === "invalid") return fail(c, 400, "The conversation is not valid or too long.");
    turns = history;
    title = titleFrom(history.find((turn) => turn.role === "user")?.content ?? "Conversation");
  }

  let plan: Plan;
  try {
    plan = summarizePlan(title, turns, config.limits);
  } catch (error) {
    return fail(c, 400, error instanceof Error ? error.message : "There is nothing to summarize yet.");
  }
  const prefs = await prefsOf(db, who.userId);
  const estimate = estimatePlan(plan.steps, plan.input);
  // Development only: make the first run fail at a given step, to test Resume.
  const testFailStep =
    config.isDev && Number.isInteger(body.testFailStep) && (body.testFailStep as number) >= 1 ? (body.testFailStep as number) : null;

  const id = randomToken(16);
  const now = Date.now();
  await db.batch([
    db
      .prepare(
        `INSERT INTO tasks (id, owner, user_id, kind, title, status, input, sources, permissions, estimate, email_updates,
           test_fail_step, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 'proposed', ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)`,
      )
      .bind(
        id,
        who.owner,
        who.userId,
        "summarize-conversation",
        plan.title,
        JSON.stringify(plan.input),
        JSON.stringify(plan.sources),
        JSON.stringify(prefs.permissions),
        JSON.stringify(estimate),
        who.userId && prefs.emailTaskUpdates ? 1 : 0,
        testFailStep,
        now,
      ),
    ...insertStepStatements(db, id, plan.steps),
  ]);

  // "Start without a plan" is only for small tasks, and only when the person switched the plan off for them.
  if (body.start === true && who.userId && !prefs.planSmallTasks && isSmallTask(plan.steps, config.limits)) {
    const task = (await ownTask(db, who.owner, id))!;
    const refused = await approve(c, task, who.userId);
    if (refused) return refused;
  }
  const task = (await ownTask(db, who.owner, id))!;
  return c.json<TaskResponse>({ task: toDetail(task, await stepsOf(db, id)) }, 201);
});

/** A research plan: the model breaks the question down (one small call), the rest is computed. */
async function createResearch(c: Context<AppEnv>, who: { owner: string; userId: string | null }, body: Record<string, unknown>) {
  const { config } = c.var;
  const db = c.env.DB;
  const question = cleanQuestion(body.question);
  if (typeof question !== "string") return fail(c, 400, question.error);
  if (!config.openRouterKey || !config.tavilyKey) return fail(c, 503, "Research is not available right now.");

  let subQuestions: SubQuestion[];
  let planCostUsd = 0;
  try {
    ({ subQuestions, costUsd: planCostUsd } = await proposeSubQuestions(await gateOf(c), question));
  } catch (error) {
    if (error instanceof GateError && (error.code === "paused" || error.code === "unavailable")) return fail(c, error.status, error.message);
    // The plan can still be made without the breakdown: one search for the question itself.
    subQuestions = [{ question, query: question.slice(0, 200) }];
  }
  // Development only: known pages read first, to test the shield.
  const testSources =
    config.isDev && Array.isArray(body.testSources)
      ? (body.testSources as unknown[]).filter((url): url is string => typeof url === "string").slice(0, 3)
      : [];
  const input: ResearchInput = { question, subQuestions, ...(testSources.length ? { testSources } : {}) };
  const steps = researchSteps(input);
  const estimate = estimateResearch(steps, planCostUsd);
  const prefs = await prefsOf(db, who.userId);
  const sources: TaskResource[] = subQuestions.map((sub) => ({ kind: "web", query: sub.query }));

  const id = randomToken(16);
  const now = Date.now();
  await db.batch([
    db
      .prepare(
        `INSERT INTO tasks (id, owner, user_id, kind, title, status, input, sources, permissions, estimate, email_updates,
           test_fail_step, created_at, updated_at)
         VALUES (?1, ?2, ?3, 'research', ?4, 'proposed', ?5, ?6, ?7, ?8, ?9, NULL, ?10, ?10)`,
      )
      .bind(
        id,
        who.owner,
        who.userId,
        `Research: ${question.length > 90 ? `${question.slice(0, 89)}…` : question}`,
        JSON.stringify(input),
        JSON.stringify(sources),
        JSON.stringify(prefs.permissions),
        JSON.stringify(estimate),
        who.userId && prefs.emailTaskUpdates ? 1 : 0,
        now,
      ),
    ...insertStepStatements(db, id, steps),
  ]);
  const task = (await ownTask(db, who.owner, id))!;
  return c.json<TaskResponse>({ task: toDetail(task, await stepsOf(db, id)) }, 201);
}

/** A watcher plan: first snapshots of each page (or the news), then "Start watching". */
async function createWatcher(c: Context<AppEnv>, who: { owner: string; userId: string | null }, body: Record<string, unknown>) {
  const { config } = c.var;
  const db = c.env.DB;
  if (!who.userId) return fail(c, 403, "Sign in to use Watchers: they email you and run while you are away.");
  const testHosts = config.isDev ? (c.env.TEST_FETCH_HOSTS ?? "").split(",").map((host) => host.trim()).filter(Boolean) : [];
  const draft = parseWatcherRequest(body.watcher, config.limits.watchers.maxUrls, testHosts);
  if (typeof draft === "string") return fail(c, 400, draft);
  const limit = config.limits.user.activeWatchers;
  if ((await activeWatcherCount(db, who.userId)) >= limit) {
    return fail(c, 429, `You already have ${limit} active watchers. Pause or delete one first.`);
  }
  if (draft.kind === "news" && !config.tavilyKey) return fail(c, 503, "News watching is not available right now.");
  const steps = watcherSteps(draft);
  const prefs = await prefsOf(db, who.userId);
  const id = randomToken(16);
  const now = Date.now();
  await db.batch([
    db
      .prepare(
        `INSERT INTO tasks (id, owner, user_id, kind, title, status, input, sources, permissions, estimate, email_updates,
           test_fail_step, created_at, updated_at)
         VALUES (?1, ?2, ?3, 'watcher', ?4, 'proposed', ?5, ?6, ?7, ?8, ?9, NULL, ?10, ?10)`,
      )
      .bind(
        id,
        who.owner,
        who.userId,
        `Watcher: ${draft.name}`,
        JSON.stringify({ draft }),
        JSON.stringify(watcherSources(draft)),
        JSON.stringify(prefs.permissions),
        JSON.stringify(watcherEstimate()),
        // Change emails are on unless the person turned task emails off.
        prefs.emailTaskUpdates ? 1 : 0,
        now,
      ),
    ...insertStepStatements(db, id, steps),
  ]);
  const task = (await ownTask(db, who.owner, id))!;
  return c.json<TaskResponse>({ task: toDetail(task, await stepsOf(db, id)) }, 201);
}

/* ---------- read ---------- */

tasks.get("/tasks", async (c) => {
  const who = await ownerOf(c);
  if (!who) return c.json<TasksResponse>({ tasks: [] });
  const { results } = await c.env.DB.prepare(
    `SELECT t.*,
       (SELECT COUNT(*) FROM task_steps s WHERE s.task_id = t.id AND s.status = 'done') AS steps_done,
       (SELECT COUNT(*) FROM task_steps s WHERE s.task_id = t.id) AS steps_total
     FROM tasks t WHERE t.owner = ?1 ORDER BY t.updated_at DESC LIMIT 100`,
  )
    .bind(who.owner)
    .all<TaskRow & { steps_done: number; steps_total: number }>();
  const rows = await Promise.all(results.map(async (row) => ({ ...(await checkStale(c, row)), steps_done: row.steps_done, steps_total: row.steps_total })));
  return c.json<TasksResponse>({ tasks: rows.map((row) => toSummary(row, { done: row.steps_done, total: row.steps_total })) });
});

tasks.get("/tasks/prefs", async (c) => {
  const { session } = c.var;
  if (!session) return fail(c, 401, "Sign in to keep task settings.");
  return c.json<{ prefs: TaskPrefs }>({ prefs: await prefsOf(c.env.DB, session.user.id) });
});

tasks.put("/tasks/prefs", async (c) => {
  const { session } = c.var;
  if (!session) return fail(c, 401, "Sign in to keep task settings.");
  const body = await readJson(c);
  const permissions = parsePermissions(body?.permissions);
  if (!body || !permissions || typeof body.planSmallTasks !== "boolean" || typeof body.emailTaskUpdates !== "boolean") {
    return fail(c, 400, "Those settings are not valid. Sites must be host names such as example.com.");
  }
  await c.env.DB.prepare(
    `INSERT INTO user_prefs (user_id, task_permissions, plan_small_tasks, email_task_updates, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(user_id) DO UPDATE SET task_permissions = ?2, plan_small_tasks = ?3, email_task_updates = ?4, updated_at = ?5`,
  )
    .bind(session.user.id, JSON.stringify(permissions), body.planSmallTasks ? 1 : 0, body.emailTaskUpdates ? 1 : 0, Date.now())
    .run();
  return c.json<{ prefs: TaskPrefs }>({ prefs: await prefsOf(c.env.DB, session.user.id) });
});

tasks.get("/tasks/:id", async (c) => {
  const who = await ownerOf(c);
  if (!who) return fail(c, 404, "That task was not found.");
  const task = await ownTask(c.env.DB, who.owner, c.req.param("id"));
  if (!task) return fail(c, 404, "That task was not found.");
  return detail(c, await checkStale(c, task));
});

/* ---------- change ---------- */

/** Edit a proposed plan (steps, instructions, permissions), or the permissions of a failed task before Resume. */
tasks.patch("/tasks/:id", async (c) => {
  const who = await ownerOf(c);
  if (!who) return fail(c, 404, "That task was not found.");
  const db = c.env.DB;
  const task = await ownTask(db, who.owner, c.req.param("id"));
  if (!task) return fail(c, 404, "That task was not found.");
  const body = (await readJson(c)) as EditTaskRequest | null;
  if (!body) return fail(c, 400, "Send a JSON body.");

  const editsPlan = body.keep !== undefined || body.instructions !== undefined;
  if (task.status !== "proposed" && !(task.status === "failed" && !editsPlan)) {
    return fail(c, 409, editsPlan ? "Steps can only be changed before the plan is approved." : "Permissions can only be changed before the task runs, or before you resume it.");
  }
  const permissions = body.permissions === undefined ? null : parsePermissions(body.permissions);
  if (body.permissions !== undefined) {
    if (!permissions) return fail(c, 400, "Those permissions are not valid. Sites must be host names such as example.com.");
  }

  const statements: D1PreparedStatement[] = [];
  const now = Date.now();
  if (editsPlan) {
    const current: PlannedStep[] = (await stepsOf(db, task.id)).map(plannedStep);
    const edited = applyPlanEdit(current, body);
    if (typeof edited === "string") return fail(c, 400, edited);
    const estimate =
      task.kind === "research"
        ? estimateResearch(edited, (JSON.parse(task.estimate) as { planCostUsd?: number }).planCostUsd ?? 0)
        : task.kind === "watcher"
          ? watcherEstimate()
          : estimatePlan(edited, parseInput(task) as TaskInput);
    statements.push(
      db.prepare("DELETE FROM task_steps WHERE task_id = ?1").bind(task.id),
      ...insertStepStatements(db, task.id, edited),
      db.prepare("UPDATE tasks SET estimate = ?1 WHERE id = ?2").bind(JSON.stringify(estimate), task.id),
    );
  }
  if (permissions) statements.push(db.prepare("UPDATE tasks SET permissions = ?1 WHERE id = ?2").bind(JSON.stringify(permissions), task.id));
  // Applied only if the task is still in the state checked above.
  statements.push(db.prepare("UPDATE tasks SET updated_at = ?1 WHERE id = ?2").bind(now, task.id));
  const guard = await db.prepare("SELECT status FROM tasks WHERE id = ?1").bind(task.id).first<{ status: string }>();
  if (guard?.status !== task.status) return fail(c, 409, "The task changed in the meantime. Reload and try again.");
  await db.batch(statements);
  return detail(c, (await ownTask(db, who.owner, task.id))!);
});

tasks.post("/tasks/:id/approve", async (c) => {
  const who = await ownerOf(c);
  if (!who) return fail(c, 404, "That task was not found.");
  const task = await ownTask(c.env.DB, who.owner, c.req.param("id"));
  if (!task) return fail(c, 404, "That task was not found.");
  if (task.status !== "proposed") return fail(c, 409, "This plan was already approved or cancelled.");
  const refused = await approve(c, task, who.userId);
  if (refused) return refused;
  return detail(c, (await ownTask(c.env.DB, who.owner, task.id))!);
});

tasks.post("/tasks/:id/cancel", async (c) => {
  const who = await ownerOf(c);
  if (!who) return fail(c, 404, "That task was not found.");
  const db = c.env.DB;
  const task = await ownTask(db, who.owner, c.req.param("id"));
  if (!task) return fail(c, 404, "That task was not found.");
  const now = Date.now();
  // The running step notices within seconds, stops its model call and records what it cost.
  const update = await db
    .prepare(
      "UPDATE tasks SET status = 'cancelled', finished_at = ?1, updated_at = ?1 WHERE id = ?2 AND owner = ?3 AND status IN ('proposed', 'waiting', 'running')",
    )
    .bind(now, task.id, who.owner)
    .run();
  if (!update.meta.changes) return fail(c, 409, "This task has already finished.");
  return detail(c, (await ownTask(db, who.owner, task.id))!);
});

tasks.post("/tasks/:id/resume", async (c) => {
  const who = await ownerOf(c);
  if (!who) return fail(c, 404, "That task was not found.");
  const db = c.env.DB;
  const task = await ownTask(db, who.owner, c.req.param("id"));
  if (!task) return fail(c, 404, "That task was not found.");
  if (task.status !== "failed") return fail(c, 409, "Only a task that failed or was interrupted can be resumed.");
  if (!c.var.config.openRouterKey) return fail(c, 503, "AI is not available right now, so tasks cannot run.");
  try {
    await admit(await gateOf(c), null); // Pause stops resuming too.
  } catch (error) {
    if (error instanceof GateError) return fail(c, error.status, error.message);
    throw error;
  }
  const limit = activeLimit(c, who.userId);
  const now = Date.now();
  const update = await db
    .prepare(
      `UPDATE tasks SET status = 'waiting', run = run + 1, error = NULL, finished_at = NULL, started_at = NULL, updated_at = ?1
       WHERE id = ?2 AND owner = ?3 AND status = 'failed'
         AND (SELECT COUNT(*) FROM tasks WHERE owner = ?3 AND status IN ('waiting', 'running')) < ?4`,
    )
    .bind(now, task.id, who.owner, limit)
    .run();
  if (!update.meta.changes) {
    const current = await ownTask(db, who.owner, task.id);
    if (current?.status !== "failed") return fail(c, 409, "Only a task that failed or was interrupted can be resumed.");
    return fail(c, 429, `You can run ${limit} ${limit === 1 ? "task" : "tasks"} at once. Wait for one to finish, or cancel it.`);
  }
  // Steps with a checkpoint stay done; the rest run again.
  await db
    .prepare("UPDATE task_steps SET status = 'pending', error = NULL WHERE task_id = ?1 AND status IN ('failed', 'blocked', 'cancelled', 'running')")
    .bind(task.id)
    .run();
  if (!(await startRun(c, task.id, task.run + 1))) return fail(c, 503, "The task could not be started. Please try again.");
  return detail(c, (await ownTask(db, who.owner, task.id))!);
});

tasks.delete("/tasks/:id", async (c) => {
  const who = await ownerOf(c);
  if (!who) return fail(c, 404, "That task was not found.");
  const db = c.env.DB;
  const task = await ownTask(db, who.owner, c.req.param("id"));
  if (!task) return fail(c, 404, "That task was not found.");
  if (task.status === "waiting" || task.status === "running") return fail(c, 409, "Cancel the task before deleting it.");
  await db.batch([
    db.prepare("DELETE FROM task_steps WHERE task_id = ?1").bind(task.id),
    db.prepare("DELETE FROM tasks WHERE id = ?1 AND owner = ?2 AND status NOT IN ('waiting', 'running')").bind(task.id, who.owner),
  ]);
  return c.json({ ok: true });
});
