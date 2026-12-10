/**
 * Models Nythra can use, by role. Prices are USD per million tokens, read from
 * https://openrouter.ai/api/v1/models on 2026-12-10. They are only used to estimate a call
 * before it runs; the ledger always records the real cost OpenRouter reports.
 */
export type ModelRole = "default" | "analysis" | "cheaper" | "free";

export type ModelInfo = {
  id: string;
  label: string;
  inputPerMillion: number;
  outputPerMillion: number;
  /** Ask the model not to spend tokens on hidden reasoning (free reasoning models would otherwise run out of tokens). */
  noReasoning?: boolean;
};

// Owner's choice (2026-12-10): quality first. Sonnet answers by default; from 80% of the daily
// budget Haiku takes over (still Claude), then the free model once the budget is spent.
export const MODELS: Record<ModelRole, ModelInfo> = {
  default: { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5", inputPerMillion: 2, outputPerMillion: 10 },
  analysis: { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5", inputPerMillion: 2, outputPerMillion: 10 },
  cheaper: { id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5", inputPerMillion: 0.1, outputPerMillion: 0.5 },
  // Pinned (owner's choice, 2026-12-10) instead of the openrouter/free router, which picked models as small
  // as 1.7B. Tested: correct short answers in about 2 s with reasoning switched off.
  free: {
    id: "nvidia/nemotron-3.5-super-vl:free",
    label: "Nemotron 3.5 Super (free)",
    inputPerMillion: 0,
    outputPerMillion: 0,
    noReasoning: true,
  },
};

/** "normal" uses the role's model; "cheaper" from 80% of the budget; "low-power" once it is spent. */
export type BudgetMode = "normal" | "cheaper" | "low-power";
