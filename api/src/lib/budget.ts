import type { BudgetMode, ModelInfo, ModelRole } from "@nythra/shared";
import { MODELS } from "@nythra/shared";

/** Which mode the day's spend puts Nythra in. Pure, unit tested. */
export function budgetMode(spentUsd: number, reservedUsd: number, budgetUsd: number, cheaperAt: number): BudgetMode {
  if (!(budgetUsd > 0)) return "low-power";
  const used = (spentUsd + reservedUsd) / budgetUsd;
  if (used >= 1) return "low-power";
  if (used >= cheaperAt) return "cheaper";
  return "normal";
}

/** Rough, deliberately high token count for text (about 3 characters per token). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3) + 4;
}

/** Tokens a model counts for one image (about 1,600 px on the long side). */
export const IMAGE_TOKENS = 1600;

/** Estimated input tokens of a message's content: text, plus a fixed amount per image. */
export function estimateContentTokens(content: string | { type: string; text?: string }[]): number {
  if (typeof content === "string") return estimateTokens(content);
  return content.reduce((sum, part) => sum + (part.type === "text" ? estimateTokens(part.text ?? "") : IMAGE_TOKENS), 0);
}

export function estimateCostUsd(model: ModelInfo, inputTokens: number, outputTokens: number): number {
  return (inputTokens * model.inputPerMillion + outputTokens * model.outputPerMillion) / 1_000_000;
}

/** Models to try in order for a role in a mode: the best allowed first, the free model last. */
export function modelLadder(role: Exclude<ModelRole, "cheaper" | "free">, mode: BudgetMode): ModelInfo[] {
  if (mode === "low-power") return [MODELS.free];
  if (mode === "cheaper") return [MODELS.cheaper, MODELS.free];
  return [MODELS[role], MODELS.cheaper, MODELS.free];
}

export type BudgetRow = { spent_usd: number; reserved_usd: number };

export async function readBudget(db: D1Database, day: string): Promise<BudgetRow> {
  const row = await db.prepare("SELECT spent_usd, reserved_usd FROM budget_days WHERE day = ?1").bind(day).first<BudgetRow>();
  return row ?? { spent_usd: 0, reserved_usd: 0 };
}

/**
 * Holds `estimateUsd` of today's budget for a call about to run. Fails (false) when it would not fit,
 * atomically, so parallel calls cannot overspend.
 */
export async function reserveBudget(db: D1Database, day: string, estimateUsd: number, budgetUsd: number): Promise<boolean> {
  if (estimateUsd <= 0) return true;
  const [, update] = await db.batch([
    db.prepare("INSERT INTO budget_days (day, spent_usd, reserved_usd) VALUES (?1, 0, 0) ON CONFLICT(day) DO NOTHING").bind(day),
    db
      .prepare(
        `UPDATE budget_days SET reserved_usd = reserved_usd + ?2
         WHERE day = ?1 AND spent_usd + reserved_usd + ?2 <= ?3 RETURNING day`,
      )
      .bind(day, estimateUsd, budgetUsd),
  ]);
  return (update?.results.length ?? 0) > 0;
}

/** Replaces a reservation with the real cost. */
export async function settleBudget(db: D1Database, day: string, estimateUsd: number, actualUsd: number) {
  await db
    .prepare(
      `INSERT INTO budget_days (day, spent_usd, reserved_usd) VALUES (?1, ?3, 0)
       ON CONFLICT(day) DO UPDATE SET spent_usd = spent_usd + ?3, reserved_usd = MAX(0, reserved_usd - ?2)`,
    )
    .bind(day, estimateUsd, actualUsd)
    .run();
}
