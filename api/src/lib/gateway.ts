import type { Context } from "hono";
import { getSignedCookie } from "hono/cookie";
import type { BudgetMode, ModelRole, QuotaKind } from "@nythra/shared";
import { MODELS } from "@nythra/shared";
import type { AppEnv } from "./app-env";
import type { Config } from "./config";
import { budgetMode, estimateContentTokens, estimateCostUsd, estimateTokens, modelLadder, readBudget, reserveBudget, settleBudget } from "./budget";
import { hmacHex } from "./crypto";
import { ledgerStatement } from "./ledger";
import type { ChatMessage, ChatUsage } from "./openrouter";
import { fetchGenerationCost, OpenRouterError, startChat } from "./openrouter";
import type { QuotaCheck, Requester } from "./quota";
import { consumeQuota, quotaChecks, QUOTA_LABELS, refundQuota } from "./quota";
import { GUEST_COOKIE } from "./session";
import { isPaused } from "./settings";
import { nextUtcMidnight, utcDay } from "./time";

/** A paid call that was refused before it ran. The message is shown to the person as is. */
export class GateError extends Error {
  constructor(
    readonly status: 403 | 429 | 502 | 503,
    readonly code: "paused" | "quota" | "unavailable" | "sign-in" | "provider",
    message: string,
    readonly retryAt: number | null = null,
  ) {
    super(message);
  }
}

/**
 * What a paid call needs to know, inside a request or in a background task:
 * the database, the configuration, who it is for, and how to finish work after a response.
 */
export type Gate = {
  db: D1Database;
  config: Config;
  requester: Requester;
  waitUntil: (promise: Promise<unknown>) => void;
};

/** The gate for an HTTP request. */
export async function gateOf(c: Context<AppEnv>): Promise<Gate> {
  return {
    db: c.env.DB,
    config: c.var.config,
    requester: await requesterOf(c),
    waitUntil: (promise) => c.executionCtx.waitUntil(promise),
  };
}

/** Who is asking: the signed-in user, or a guest (by hashed guest cookie) — always with the network. */
export async function requesterOf(c: Context<AppEnv>): Promise<Requester> {
  const { session, ipKey, config } = c.var;
  if (session) return { kind: "user", userId: session.user.id, ipKey };
  let guestKey: string | null = null;
  if (config.sessionSecret) {
    const cookie = await getSignedCookie(c, config.sessionSecret, GUEST_COOKIE, "host");
    if (typeof cookie === "string" && cookie) guestKey = await hmacHex(config.sessionSecret, `guest:${cookie}`);
  }
  return { kind: "guest", guestKey, ipKey };
}

export function ledgerSubject(requester: Requester): { userId: string | null; subject: string } {
  if (requester.kind === "user") return { userId: requester.userId, subject: `user:${requester.userId}` };
  return { userId: null, subject: requester.guestKey ? `guest:${requester.guestKey}` : `ip-guest:${requester.ipKey}` };
}

function quotaMessage(kind: QuotaKind, limit: number, signedIn: boolean, isNetwork: boolean, resetsAt: number) {
  const reset = `It resets at 00:00 UTC (${new Date(resetsAt).toISOString().slice(11, 16)} UTC).`;
  const label = QUOTA_LABELS[kind].toLowerCase();
  if (limit <= 0) return `Sign in to use ${label}.`;
  if (isNetwork) return `This network has used today's ${label} (${limit}). ${reset}`;
  const more = signedIn ? "" : " Sign in for more.";
  return `You have used all ${limit} ${label} for today. ${reset}${more}`;
}

/** Refuses when paused, then takes one unit of quota. Returns the checks (to refund on failure). */
export async function admit(gate: Omit<Gate, "waitUntil">, kind: QuotaKind | null): Promise<QuotaCheck[]> {
  const { db, requester } = gate;
  if ((await isPaused(db)).paused) {
    throw new GateError(503, "paused", "Nythra is paused by its operator, so paid work is stopped for now. Please try again later.");
  }
  if (!kind) return [];
  const checks = quotaChecks(requester, kind, gate.config.limits);
  const day = utcDay();
  const result = await consumeQuota(db, kind, checks, day);
  if (!result.ok) {
    const resetsAt = nextUtcMidnight();
    const signedIn = requester.kind === "user";
    throw new GateError(
      result.failed.limit <= 0 ? 403 : 429,
      result.failed.limit <= 0 ? "sign-in" : "quota",
      quotaMessage(kind, result.failed.limit, signedIn, result.index > 0 || result.failed.subject.startsWith("ip"), resetsAt),
      resetsAt,
    );
  }
  return checks;
}

export type AiRequest = {
  feature: string;
  role: Exclude<ModelRole, "cheaper" | "free">;
  /** The prompt, or a function that builds it for the mode the budget picks (e.g. to mention low-power). */
  messages: ChatMessage[] | ((mode: BudgetMode) => ChatMessage[]);
  maxTokens: number;
  /** Quota to take one unit from; null for calls that are not the person's (none yet). */
  quota: QuotaKind | null;
  signal?: AbortSignal;
};

export type AiResult = {
  text: string;
  model: string;
  mode: BudgetMode;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  status: "ok" | "aborted" | "error" | "estimated";
};

export type AiCall = {
  /** Model id that was asked (the free router reports the real one in the result). */
  model: string;
  mode: BudgetMode;
  /** Text as it streams. Iterate to the end (or stop early); the call is settled either way. */
  text: AsyncGenerator<string>;
  /** Resolves after the cost is written to the ledger and the budget. */
  settled: Promise<AiResult>;
};

/**
 * The only way to call a model. Order: paused? → quota → budget picks the model → call →
 * real cost into ledger and budget. A failure before the answer starts gives the quota back.
 */
export async function startAi(gate: Gate, request: AiRequest): Promise<AiCall> {
  const { config, requester } = gate;
  const db = gate.db;
  if (!config.openRouterKey) throw new GateError(503, "unavailable", "AI is not available right now.");

  const checks = await admit(gate, request.quota);
  const day = utcDay();
  const budget = config.limits.aiBudgetUsdPerDay;

  try {
    const row = await readBudget(db, day);
    const mode = budgetMode(row.spent_usd, row.reserved_usd, budget, config.limits.aiCheaperModelAt);
    const build = typeof request.messages === "function" ? request.messages : () => request.messages as ChatMessage[];
    const inputTokens = build("normal").reduce((sum, message) => sum + estimateContentTokens(message.content), 0);

    // Reserve the estimate for the best model that still fits; the free model always fits.
    let model = MODELS.free;
    let estimateUsd = 0;
    for (const candidate of modelLadder(request.role, mode)) {
      const estimate = estimateCostUsd(candidate, inputTokens, request.maxTokens);
      if (await reserveBudget(db, day, estimate, budget)) {
        model = candidate;
        estimateUsd = estimate;
        break;
      }
    }
    const effectiveMode: BudgetMode = model.id === MODELS.free.id ? "low-power" : model.id === MODELS.cheaper.id ? "cheaper" : mode;

    let started;
    try {
      started = await startChat({
        apiKey: config.openRouterKey,
        model: model.id,
        messages: build(effectiveMode),
        maxTokens: request.maxTokens,
        noReasoning: model.noReasoning,
        signal: request.signal,
        referer: config.primaryOrigin,
      });
    } catch (error) {
      await settleBudget(db, day, estimateUsd, 0);
      throw error;
    }

    const who = ledgerSubject(requester);
    let resolveSettled!: (result: AiResult) => void;
    const settled = new Promise<AiResult>((resolve) => (resolveSettled = resolve));

    const text = (async function* () {
      let collected = "";
      let usage: ChatUsage | null = null;
      let answeredBy: string | null = null;
      let status: AiResult["status"] = "ok";
      try {
        for await (const event of started.events) {
          if (event.type === "text") {
            collected += event.text;
            yield event.text;
          } else {
            usage = event.usage;
            answeredBy = event.model;
          }
        }
      } catch (error) {
        status = request.signal?.aborted ? "aborted" : "error";
        if (!(error instanceof OpenRouterError) && !request.signal?.aborted) console.error("AI stream failed", error);
      } finally {
        // Runs on normal end, on error, and when the consumer stops early (Stop).
        if (status === "ok" && !usage) status = "aborted";
        const settle = async (): Promise<AiResult> => {
          // Failed before any answer: the person gets their quota back.
          if (status === "error" && collected === "" && request.quota) {
            await refundQuota(db, request.quota, checks, day);
          }
          let final = usage;
          if ((!final || final.costUsd === null) && started.generationId) {
            final = (await fetchGenerationCost(config.openRouterKey!, started.generationId)) ?? final;
          }
          let costUsd = final?.costUsd ?? null;
          let recorded = status;
          if (costUsd === null) {
            // No figure from OpenRouter: record a conservative estimate and say so.
            costUsd = estimateCostUsd(model, inputTokens, estimateTokens(collected));
            recorded = "estimated";
          }
          const tokensIn = final?.tokensIn ?? inputTokens;
          const tokensOut = final?.tokensOut ?? estimateTokens(collected);
          await db.batch([ledgerStatement(db, {
            ...who,
            feature: request.feature,
            provider: "openrouter",
            model: answeredBy ?? model.id,
            mode: effectiveMode,
            tokensIn,
            tokensOut,
            costUsd,
            status: recorded,
            generationId: started.generationId,
          })]);
          await settleBudget(db, day, estimateUsd, costUsd);
          return { text: collected, model: answeredBy ?? model.id, mode: effectiveMode, tokensIn, tokensOut, costUsd, status: recorded };
        };
        const done = settle().then(
          (result) => {
            resolveSettled(result);
            return result;
          },
          (error) => {
            console.error("Ledger write failed", error);
            const result: AiResult = { text: collected, model: model.id, mode: effectiveMode, tokensIn: 0, tokensOut: 0, costUsd: 0, status: "error" };
            resolveSettled(result);
            return result;
          },
        );
        gate.waitUntil(done);
      }
    })();

    return { model: model.id, mode: effectiveMode, text, settled };
  } catch (error) {
    await refundQuota(db, request.quota ?? "", request.quota ? checks : [], day);
    if (error instanceof GateError) throw error;
    if (error instanceof OpenRouterError) {
      throw new GateError(502, "provider", "The AI provider did not answer. Nothing was charged to your quota; please try again.");
    }
    throw error;
  }
}
