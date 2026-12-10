import { Hono } from "hono";
import type { AppEnv } from "../lib/app-env";
import { fail } from "../lib/http";
import { normalizeEmail } from "../lib/email-address";

/** Development-only helpers. Every route answers 404 unless ENVIRONMENT is "development". */
export const dev = new Hono<AppEnv>();

dev.use("*", async (c, next) => {
  if (!c.var.config.isDev) return fail(c, 404, "Not found");
  await next();
});

/** The latest emails sent to an address, so tests can read real sign-in codes. */
dev.get("/outbox", async (c) => {
  const to = normalizeEmail(c.req.query("to"));
  if (!to) return fail(c, 400, "Add ?to=<email>.");
  const { results } = await c.env.DB.prepare(
    "SELECT subject, body, created_at FROM dev_outbox WHERE to_email = ?1 ORDER BY created_at DESC LIMIT 20",
  )
    .bind(to)
    .all<{ subject: string; body: string; created_at: number }>();
  return c.json({
    messages: results.map((row) => ({ subject: row.subject, body: row.body, sentAt: new Date(row.created_at).toISOString() })),
  });
});
