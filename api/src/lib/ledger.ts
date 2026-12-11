import { randomToken } from "./crypto";
import { utcDay } from "./time";

export type LedgerEntry = {
  userId: string | null;
  /** "user:<id>", "guest:<hash>", "ip-guest:<hash>" or "system". */
  subject: string;
  feature: string;
  provider: "openrouter" | "tavily" | "resend";
  model?: string | null;
  mode?: string | null;
  tokensIn?: number;
  tokensOut?: number;
  /** Tavily credits or emails sent. */
  units?: number;
  costUsd: number;
  /** ok · error · aborted · estimated (cost could not be read back, estimate recorded). */
  status: "ok" | "error" | "aborted" | "estimated";
  generationId?: string | null;
  createdAt?: number;
};

export function ledgerStatement(db: D1Database, entry: LedgerEntry) {
  const createdAt = entry.createdAt ?? Date.now();
  return db
    .prepare(
      `INSERT INTO ledger (id, created_at, day, user_id, subject, feature, provider, model, mode,
         tokens_in, tokens_out, units, cost_usd, status, generation_id)
       VALUES (?1, ?2, ?3,
         -- A call that finishes after its operator account or its browser's data was deleted no longer points at them.
         (SELECT id FROM users WHERE id = ?4),
         CASE
           WHEN ?4 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users WHERE id = ?4) THEN 'deleted'
           WHEN EXISTS (SELECT 1 FROM browsers WHERE owner = ?5 AND deleted_at IS NOT NULL) THEN 'deleted'
           ELSE ?5
         END,
         ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
    )
    .bind(
      randomToken(16),
      createdAt,
      utcDay(createdAt),
      entry.userId,
      entry.subject,
      entry.feature,
      entry.provider,
      entry.model ?? null,
      entry.mode ?? null,
      entry.tokensIn ?? 0,
      entry.tokensOut ?? 0,
      entry.units ?? 0,
      entry.costUsd,
      entry.status,
      entry.generationId ?? null,
    );
}
