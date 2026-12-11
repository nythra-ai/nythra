import { Hono } from "hono";
import type { Context } from "hono";
import type { InboxResponse, WatcherResponse, WatchersResponse } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { timingSafeEqual } from "../lib/crypto";
import { fail, readJson } from "../lib/http";
import type { EventRow, WatcherRow } from "../watchers/store";
import { activeWatcherCount, toEvent, toSummary, unsubscribeToken } from "../watchers/store";
import { dispatchDue } from "../watchers/workflow";

/** Watchers and the inbox: list, history, pause, resume, delete, check now, unsubscribe. */
export const watchers = new Hono<AppEnv>();

const SIGN_IN = "Sign in to use Watchers.";

async function own(c: Context<AppEnv>, id: string): Promise<WatcherRow | null> {
  const { session } = c.var;
  if (!session || id.length > 64) return null;
  return c.env.DB.prepare("SELECT * FROM watchers WHERE id = ?1 AND user_id = ?2").bind(id, session.user.id).first<WatcherRow>();
}

watchers.get("/watchers", async (c) => {
  const { session, config } = c.var;
  if (!session) return fail(c, 401, SIGN_IN);
  const { results } = await c.env.DB.prepare("SELECT * FROM watchers WHERE user_id = ?1 ORDER BY created_at DESC").bind(session.user.id).all<WatcherRow>();
  return c.json<WatchersResponse>({ watchers: results.map(toSummary), limit: config.limits.user.activeWatchers });
});

watchers.get("/watchers/:id", async (c) => {
  const row = await own(c, c.req.param("id"));
  if (!row) return fail(c, 404, "That watcher was not found.");
  const { results } = await c.env.DB.prepare(
    "SELECT e.*, w.name AS watcher_name FROM watcher_events e LEFT JOIN watchers w ON w.id = e.watcher_id WHERE e.watcher_id = ?1 ORDER BY e.created_at DESC LIMIT 100",
  )
    .bind(row.id)
    .all<EventRow & { watcher_name: string | null }>();
  return c.json<WatcherResponse>({ watcher: toSummary(row), events: results.map(toEvent) });
});

watchers.post("/watchers/:id/pause", async (c) => {
  const row = await own(c, c.req.param("id"));
  if (!row) return fail(c, 404, "That watcher was not found.");
  await c.env.DB.prepare("UPDATE watchers SET status = 'paused', running_since = NULL, updated_at = ?1 WHERE id = ?2").bind(Date.now(), row.id).run();
  return c.json({ ok: true });
});

watchers.post("/watchers/:id/resume", async (c) => {
  const row = await own(c, c.req.param("id"));
  if (!row) return fail(c, 404, "That watcher was not found.");
  if (row.status === "active") return c.json({ ok: true });
  const limit = c.var.config.limits.user.activeWatchers;
  const now = Date.now();
  // The limit is checked in the same statement that switches the watcher back on.
  const update = await c.env.DB.prepare(
    `UPDATE watchers SET status = 'active', failures = 0, next_run_at = MIN(next_run_at, ?1), updated_at = ?1
     WHERE id = ?2 AND (SELECT COUNT(*) FROM watchers WHERE user_id = ?3 AND status = 'active') < ?4`,
  )
    .bind(now, row.id, row.user_id, limit)
    .run();
  if (!update.meta.changes) {
    if ((await activeWatcherCount(c.env.DB, row.user_id)) >= limit) return fail(c, 429, `You already have ${limit} active watchers. Pause or delete one first.`);
    return fail(c, 409, "That watcher could not be resumed.");
  }
  return c.json({ ok: true });
});

watchers.patch("/watchers/:id", async (c) => {
  const row = await own(c, c.req.param("id"));
  if (!row) return fail(c, 404, "That watcher was not found.");
  const body = await readJson(c);
  if (typeof body?.emailUpdates !== "boolean") return fail(c, 400, "Nothing to change.");
  await c.env.DB.prepare("UPDATE watchers SET email_updates = ?1, updated_at = ?2 WHERE id = ?3").bind(body.emailUpdates ? 1 : 0, Date.now(), row.id).run();
  return c.json({ ok: true });
});

watchers.delete("/watchers/:id", async (c) => {
  const row = await own(c, c.req.param("id"));
  if (!row) return fail(c, 404, "That watcher was not found.");
  const db = c.env.DB;
  await db.batch([
    db.prepare("DELETE FROM watcher_snapshots WHERE watcher_id = ?1").bind(row.id),
    db.prepare("DELETE FROM watcher_events WHERE watcher_id = ?1").bind(row.id),
    db.prepare("DELETE FROM watchers WHERE id = ?1").bind(row.id),
  ]);
  return c.json({ ok: true });
});

/** "Check now": runs the next check at once, at most every few minutes. */
watchers.post("/watchers/:id/check", async (c) => {
  const row = await own(c, c.req.param("id"));
  if (!row) return fail(c, 404, "That watcher was not found.");
  if (row.status !== "active") return fail(c, 409, "Resume the watcher first.");
  const now = Date.now();
  const wait = c.var.config.limits.watchers.checkNowMinutes * 60_000;
  if (row.last_run_at && now - row.last_run_at < wait) {
    const minutes = Math.ceil((wait - (now - row.last_run_at)) / 60_000);
    return fail(c, 429, `This watcher was checked a moment ago. You can check again in ${minutes} minute${minutes === 1 ? "" : "s"}.`);
  }
  if (row.running_since && now - row.running_since < 30 * 60_000) return fail(c, 409, "A check is already running.");
  await c.env.DB.prepare("UPDATE watchers SET next_run_at = ?1 WHERE id = ?2").bind(now, row.id).run();
  const started = await dispatchDue(c.env, 1, now, row.id);
  if (!started) return fail(c, 503, "The check could not be started. Please try again.");
  return c.json({ ok: true });
});

/** Stops emails for one watcher, from the link in its emails. No sign-in needed; the token proves the link. */
watchers.post("/watchers/unsubscribe", async (c) => {
  const body = await readJson(c);
  const secret = c.var.config.sessionSecret;
  const id = typeof body?.id === "string" ? body.id.slice(0, 64) : "";
  const token = typeof body?.token === "string" ? body.token : "";
  if (!secret || !id || !token || !timingSafeEqual(token, await unsubscribeToken(secret, id))) {
    return fail(c, 400, "This link is not valid.");
  }
  const row = await c.env.DB.prepare("SELECT name FROM watchers WHERE id = ?1").bind(id).first<{ name: string }>();
  if (!row) return fail(c, 404, "That watcher no longer exists, so it sends no email.");
  await c.env.DB.prepare("UPDATE watchers SET email_updates = 0, updated_at = ?1 WHERE id = ?2").bind(Date.now(), id).run();
  return c.json({ ok: true, name: row.name });
});

watchers.get("/inbox", async (c) => {
  const { session } = c.var;
  if (!session) return fail(c, 401, SIGN_IN);
  const db = c.env.DB;
  const [{ results }, unread] = await Promise.all([
    db
      .prepare("SELECT e.*, w.name AS watcher_name FROM watcher_events e LEFT JOIN watchers w ON w.id = e.watcher_id WHERE e.user_id = ?1 ORDER BY e.created_at DESC LIMIT 100")
      .bind(session.user.id)
      .all<EventRow & { watcher_name: string | null }>(),
    db.prepare("SELECT COUNT(*) AS n FROM watcher_events WHERE user_id = ?1 AND read_at IS NULL").bind(session.user.id).first<{ n: number }>(),
  ]);
  return c.json<InboxResponse>({ events: results.map(toEvent), unread: unread?.n ?? 0 });
});

watchers.post("/inbox/read", async (c) => {
  const { session } = c.var;
  if (!session) return fail(c, 401, SIGN_IN);
  const body = await readJson(c);
  const ids = Array.isArray(body?.ids) ? (body.ids as unknown[]).filter((id): id is string => typeof id === "string").slice(0, 100) : null;
  const now = Date.now();
  if (ids) {
    await c.env.DB.batch(ids.map((id) => c.env.DB.prepare("UPDATE watcher_events SET read_at = ?1 WHERE id = ?2 AND user_id = ?3 AND read_at IS NULL").bind(now, id, session.user.id)));
  } else {
    await c.env.DB.prepare("UPDATE watcher_events SET read_at = ?1 WHERE user_id = ?2 AND read_at IS NULL").bind(now, session.user.id).run();
  }
  return c.json({ ok: true });
});
