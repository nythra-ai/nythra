import { Hono } from "hono";
import { DELETE_CONFIRMATION } from "@nythra/shared";
import type { MeResponse, SessionsResponse, SignInMethod } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { auditStatement } from "../lib/audit";
import { fail, readJson } from "../lib/http";
import { sendEmail } from "../lib/mailer";
import { clearSessionCookie, ensureGuestCookie } from "../lib/session";
import { deletionStatements } from "../deletion";
import { emailKey } from "./auth";

export const account = new Hono<AppEnv>();

/** Who is signed in. Guests get a random guest id cookie (for guest quotas) and `user: null`. */
account.get("/me", async (c) => {
  const { session } = c.var;
  if (!session) {
    await ensureGuestCookie(c);
    return c.json<MeResponse>({ user: null });
  }
  const methods: SignInMethod[] = ["email"];
  if (session.user.googleSub) methods.push("google");
  return c.json<MeResponse>({
    user: {
      email: session.user.email,
      displayName: session.user.displayName,
      methods,
      createdAt: new Date(session.user.createdAt).toISOString(),
      admin: c.var.config.adminEmails.includes(session.user.email.toLowerCase()),
    },
  });
});

type SessionRow = { id: string; created_at: number; last_seen_at: number; expires_at: number; user_agent: string | null };

account.get("/account/sessions", async (c) => {
  const { session } = c.var;
  if (!session) return fail(c, 401, "You are not signed in.");
  const { results } = await c.env.DB.prepare(
    `SELECT id, created_at, last_seen_at, expires_at, user_agent FROM sessions
     WHERE user_id = ?1 AND expires_at > ?2 ORDER BY last_seen_at DESC`,
  )
    .bind(session.user.id, Date.now())
    .all<SessionRow>();
  return c.json<SessionsResponse>({
    sessions: results.map((row) => ({
      createdAt: new Date(row.created_at).toISOString(),
      lastSeenAt: new Date(row.last_seen_at).toISOString(),
      expiresAt: new Date(row.expires_at).toISOString(),
      userAgent: row.user_agent,
      current: row.id === session.idHash,
    })),
  });
});

/** Deletes every row that belongs to this person (see deletion.ts), then confirms by email. */
account.post("/account/delete", async (c) => {
  const { session, config } = c.var;
  if (!session) return fail(c, 401, "You are not signed in.");
  if (!config.sessionSecret) return fail(c, 503, "Deletion is not available right now.");
  const body = await readJson(c);
  if (body?.confirm !== DELETE_CONFIRMATION) {
    return fail(c, 400, `Type ${DELETE_CONFIRMATION} to confirm.`);
  }

  const { id: userId, email } = session.user;
  const who = { userId, email, emailKey: await emailKey(config.sessionSecret, email) };
  await c.env.DB.batch([
    ...deletionStatements(c.env.DB, who),
    // Kept without any identifier: only that a deletion happened.
    auditStatement(c.env.DB, null, "account.deleted"),
  ]);
  clearSessionCookie(c);

  try {
    await sendEmail(c.env.DB, config, {
      to: email,
      subject: "Your Nythra data has been deleted",
      text: [
        "Everything Nythra stored for this email address has been deleted: your account, your sessions and your activity.",
        "Every device that was signed in is now signed out. If you sign in again later, you will start with a new, empty account.",
        "If you did not do this, reply to this email.",
      ].join("\n\n"),
    }, { feature: "account.deleted", userId: null });
  } catch {
    // The data is already gone; a missing confirmation email must not undo or block that.
    console.error("Deletion confirmation email could not be sent");
  }
  return c.json({ ok: true });
});
