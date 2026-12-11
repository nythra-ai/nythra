import { Hono } from "hono";
import type { Context } from "hono";
import { GUARDIAN_ACTIONS } from "@nythra/shared";
import type { GuardianAction, GuardianProposal, GuardianResponse } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { auditStatement } from "../lib/audit";
import { randomToken } from "../lib/crypto";
import { normalizeEmail } from "../lib/email-address";
import { fail, readJson } from "../lib/http";
import { sendEmail } from "../lib/mailer";
import { KEY_NAMES, encryptSecret, guardianNow, invalidateOverrides } from "../lib/overrides";
import { setPausedStatement } from "../lib/settings";
import { deletionStatements } from "../deletion";
import { emailKey } from "./auth";
import { afterApproval, approvalProblem, approvalsOf, effectiveStatus, executeProblem, isKeyName, limitChanges, maskEmail, mergePatch } from "../guardian/logic";
import type { GuardianRules, ProposalRow } from "../guardian/logic";

/**
 * Guardians + timelock: a dangerous admin action is proposed by an admin, approved by 2 of the 3
 * guardians (signed in with their own email), then waits 24 hours before anyone may run it.
 * Unpause needs the approvals but no wait. Pause stays instant (admin route).
 */
export const guardian = new Hono<AppEnv>();

type Role = { email: string; admin: boolean; guardian: boolean; userId: string };

function roleOf(c: Context<AppEnv>): Role | null {
  const { session, config } = c.var;
  if (!session) return null;
  const email = session.user.email.toLowerCase();
  const role = { email, admin: config.adminEmails.includes(email), guardian: config.guardianEmails.includes(email), userId: session.user.id };
  return role.admin || role.guardian ? role : null;
}

const rulesOf = (c: Context<AppEnv>): GuardianRules => c.var.config.limits.guardians;

/** Nobody else learns the page exists. */
guardian.use("*", async (c, next) => {
  if (!roleOf(c)) return fail(c, 404, "Not found");
  await next();
});

function toProposal(row: ProposalRow, now: number, rules: GuardianRules): GuardianProposal {
  return {
    id: row.id,
    action: row.action,
    summary: row.summary,
    proposedBy: row.proposed_by,
    approvals: approvalsOf(row).map((item) => ({ email: item.email, at: new Date(item.at).toISOString() })),
    status: effectiveStatus(row, now, rules),
    createdAt: new Date(row.created_at).toISOString(),
    unlockAt: row.unlock_at ? new Date(row.unlock_at).toISOString() : null,
    closedAt: row.closed_at ? new Date(row.closed_at).toISOString() : null,
    closedBy: row.closed_by,
    result: row.result,
  };
}

guardian.get("/", async (c) => {
  const role = roleOf(c)!;
  const { config } = c.var;
  const now = await guardianNow(c.env.DB, config.isDev);
  const rules = rulesOf(c);
  const { results } = await c.env.DB.prepare("SELECT * FROM guardian_proposals ORDER BY created_at DESC LIMIT 50").all<ProposalRow>();
  return c.json<GuardianResponse>({
    you: { email: role.email, admin: role.admin, guardian: role.guardian },
    guardiansConfigured: config.guardianEmails.length,
    approvalsNeeded: rules.approvalsNeeded,
    timelockHours: rules.timelockHours,
    now: new Date(now).toISOString(),
    proposals: results.map((row) => toProposal(row, now, rules)),
    keyNames: [...KEY_NAMES],
    limits: role.admin ? config.limits : null,
    admins: role.admin ? config.adminEmails : null,
  });
});

/** Admins propose. The secret in a key change is encrypted at once and never shown again. */
guardian.post("/proposals", async (c) => {
  const role = roleOf(c)!;
  const { config } = c.var;
  if (!role.admin) return fail(c, 403, "Only admins can propose.");
  if (config.guardianEmails.length < 3) return fail(c, 503, "Guardians are not set up (GUARDIAN_EMAILS needs three addresses), so dangerous actions cannot run.");
  const body = await readJson(c);
  const action = body?.action as GuardianAction;
  if (!body || !Object.hasOwn(GUARDIAN_ACTIONS, action)) return fail(c, 400, "Unknown action.");

  let params: Record<string, unknown> = {};
  let summary: string;
  switch (action) {
    case "unpause":
      summary = "Unpause Nythra (paid calls start again).";
      break;
    case "set-limits": {
      const checked = limitChanges(config.limits, body.patch);
      if ("error" in checked) return fail(c, 400, checked.error);
      params = { patch: body.patch };
      summary = `Change limits: ${checked.changes.map((change) => `${change.path} ${change.from} → ${change.to}`).join(", ")}.`;
      break;
    }
    case "set-key": {
      const value = typeof body.value === "string" ? body.value.trim() : "";
      if (!isKeyName(body.name)) return fail(c, 400, "Unknown key name.");
      if (value.length < 16 || value.length > 400 || /\s/.test(value)) return fail(c, 400, "That does not look like an API key.");
      params = { name: body.name, value: await encryptSecret(config.sessionSecret!, value) };
      summary = `Replace ${body.name} with a new key ending in …${value.slice(-4)}.`;
      break;
    }
    case "delete-user": {
      const email = normalizeEmail(body.email);
      if (!email) return fail(c, 400, "Give the email address of the account.");
      if (email === role.email) return fail(c, 400, "Use “Delete all my data” in your own account instead.");
      params = { email };
      summary = `Delete all data of the account ${maskEmail(email)}.`;
      break;
    }
    case "set-admins": {
      const emails = [...new Set((Array.isArray(body.emails) ? body.emails : []).map((item) => normalizeEmail(item)).filter((item): item is string => Boolean(item)))];
      if (!emails.length || emails.length > 10) return fail(c, 400, "Give between 1 and 10 admin email addresses.");
      params = { emails };
      summary = `Set the admins to: ${emails.join(", ")}.`;
      break;
    }
  }

  const id = randomToken(12);
  const now = await guardianNow(c.env.DB, config.isDev);
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO guardian_proposals (id, action, params, summary, proposed_by, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6)").bind(
      id,
      action,
      JSON.stringify(params),
      summary,
      role.email,
      now,
    ),
    auditStatement(c.env.DB, role.userId, "guardian.propose", `${id} ${action}`),
  ]);
  const link = config.primaryOrigin ? `\n\nReview it: ${config.primaryOrigin}/app/guardian` : "";
  for (const to of config.guardianEmails.filter((email) => email !== role.email)) {
    try {
      await sendEmail(c.env.DB, config, { to, subject: "Nythra: a guardian approval is needed", text: `${role.email} proposed: ${summary}\n\nIt needs ${rulesOf(c).approvalsNeeded} guardian approvals${GUARDIAN_ACTIONS[action].timelock ? `, then waits ${rulesOf(c).timelockHours} hours before it can run` : ""}.${link}` }, { feature: "guardian.email", userId: null });
    } catch {
      // The proposal stands; guardians also see it on the page.
    }
  }
  return c.json({ id }, 201);
});

async function proposalById(db: D1Database, id: string) {
  return id.length > 64 ? null : db.prepare("SELECT * FROM guardian_proposals WHERE id = ?1").bind(id).first<ProposalRow>();
}

/** Runs an approved proposal. Called once its timelock is over (or at once for Unpause). */
async function execute(c: Context<AppEnv>, row: ProposalRow, by: Role, now: number): Promise<string> {
  const db = c.env.DB;
  const { config } = c.var;
  const params = JSON.parse(row.params) as Record<string, unknown>;
  // Claim it first, so it runs once even if two people press Execute together.
  const claimed = await db.prepare("UPDATE guardian_proposals SET status = 'executed', closed_at = ?1, closed_by = ?2 WHERE id = ?3 AND status = 'approved'").bind(now, by.email, row.id).run();
  if (!claimed.meta.changes) return "Already handled.";
  const setting = (key: string, value: string) =>
    db.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(key, value, Date.now());
  let result: string;
  const statements: D1PreparedStatement[] = [];
  switch (row.action) {
    case "unpause":
      statements.push(setPausedStatement(db, false), auditStatement(db, by.userId, "admin.unpause", row.id));
      result = "Unpaused.";
      break;
    case "set-limits": {
      const earlier = await db.prepare("SELECT value FROM settings WHERE key = 'override:limits'").first<{ value: string }>();
      statements.push(setting("override:limits", JSON.stringify(mergePatch(earlier ? JSON.parse(earlier.value) : {}, params.patch))));
      result = "New limits in force.";
      break;
    }
    case "set-key":
      statements.push(setting(`override:key:${String(params.name)}`, String(params.value)));
      result = `${String(params.name)} replaced.`;
      break;
    case "set-admins":
      statements.push(setting("override:admins", JSON.stringify(params.emails)));
      result = "Admin list changed.";
      break;
    case "delete-user": {
      const email = String(params.email);
      const user = await db.prepare("SELECT id, email FROM users WHERE email = ?1").bind(email).first<{ id: string; email: string }>();
      if (user) {
        statements.push(...deletionStatements(db, { userId: user.id, email: user.email, emailKey: await emailKey(config.sessionSecret!, user.email) }), auditStatement(db, null, "account.deleted", `guardian ${row.id}`));
        result = "The account and its data were deleted.";
      } else result = "No account used that address any more; nothing was deleted.";
      break;
    }
  }
  // Secrets and the deleted person's address do not stay in the proposal.
  statements.push(
    db.prepare("UPDATE guardian_proposals SET result = ?1, params = '{}' WHERE id = ?2").bind(result, row.id),
    auditStatement(db, by.userId, "guardian.execute", `${row.id} ${row.action}`),
  );
  await db.batch(statements);
  invalidateOverrides();
  return result;
}

guardian.post("/proposals/:id/approve", async (c) => {
  const role = roleOf(c)!;
  const { config } = c.var;
  const rules = rulesOf(c);
  const row = await proposalById(c.env.DB, c.req.param("id"));
  if (!row) return fail(c, 404, "Not found");
  const now = await guardianNow(c.env.DB, config.isDev);
  const problem = approvalProblem(row, role.email, config.guardianEmails, now, rules);
  if (problem) return fail(c, role.guardian ? 409 : 403, problem);
  const approvals = [...approvalsOf(row), { email: role.email, at: now }];
  const next = afterApproval(row.action, approvals.length, now, rules);
  // Only applies if nobody changed the row since it was read.
  const updated = await c.env.DB.prepare("UPDATE guardian_proposals SET approvals = ?1, status = ?2, approved_at = ?3, unlock_at = ?4 WHERE id = ?5 AND approvals = ?6 AND status = 'pending'")
    .bind(JSON.stringify(approvals), next.status, next.status === "approved" ? now : null, next.unlockAt, row.id, row.approvals)
    .run();
  if (!updated.meta.changes) return fail(c, 409, "Someone else acted on this at the same moment. Reload and try again.");
  await auditStatement(c.env.DB, role.userId, "guardian.approve", row.id).run();
  let result: string | null = null;
  if (next.runNow) result = await execute(c, { ...row, status: "approved", approvals: JSON.stringify(approvals), unlock_at: now }, role, now);
  return c.json({ status: next.runNow ? "executed" : next.status, unlockAt: next.unlockAt ? new Date(next.unlockAt).toISOString() : null, result });
});

guardian.post("/proposals/:id/execute", async (c) => {
  const role = roleOf(c)!;
  const { config } = c.var;
  const row = await proposalById(c.env.DB, c.req.param("id"));
  if (!row) return fail(c, 404, "Not found");
  const now = await guardianNow(c.env.DB, config.isDev);
  const problem = executeProblem(row, now, rulesOf(c));
  if (problem) return fail(c, 409, problem);
  const result = await execute(c, row, role, now);
  return c.json({ status: "executed", result });
});

/** Any admin or guardian can stop a proposal before it runs (the safe direction). */
guardian.post("/proposals/:id/cancel", async (c) => {
  const role = roleOf(c)!;
  const { config } = c.var;
  const row = await proposalById(c.env.DB, c.req.param("id"));
  if (!row) return fail(c, 404, "Not found");
  const now = await guardianNow(c.env.DB, config.isDev);
  const status = effectiveStatus(row, now, rulesOf(c));
  if (status !== "pending" && status !== "approved") return fail(c, 409, "This proposal is closed.");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE guardian_proposals SET status = 'cancelled', closed_at = ?1, closed_by = ?2, params = '{}', result = 'Cancelled.' WHERE id = ?3 AND status IN ('pending', 'approved')").bind(now, role.email, row.id),
    auditStatement(c.env.DB, role.userId, "guardian.cancel", row.id),
  ]);
  return c.json({ status: "cancelled" });
});
