import { randomToken } from "./crypto";

export type AuditAction =
  | "login.email"
  | "login.google"
  | "logout"
  | "logout.everywhere"
  | "account.deleted"
  | "browser.deleted"
  | "browser.linked"
  | "admin.pause"
  | "admin.unpause"
  | "admin.report"
  | "guardian.propose"
  | "guardian.approve"
  | "guardian.execute"
  | "guardian.cancel";

/** Records what happened, never secrets: no codes, tokens or cookies. */
export function auditStatement(db: D1Database, userId: string | null, action: AuditAction, detail?: string) {
  return db
    .prepare("INSERT INTO audit_log (id, user_id, action, detail, created_at) VALUES (?1, ?2, ?3, ?4, ?5)")
    .bind(randomToken(16), userId, action, detail ?? null, Date.now());
}
