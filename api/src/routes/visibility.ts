import { Hono } from "hono";
import type { Seal } from "@nythra/shared";
import { sealResult } from "../library/seal";
import type { Context } from "hono";
import type { QuotaKind, VisibilityReport } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { requesterOf } from "../lib/gateway";
import { fail, readJson } from "../lib/http";
import type { QuotaCheck } from "../lib/quota";
import { consumeQuota, quotaChecks, refundQuota, QUOTA_LABELS } from "../lib/quota";
import { nextUtcMidnight, utcDay } from "../lib/time";
import { prefsOf } from "../tasks/store";
import { ownerKey } from "../lib/owner";
import { visibilityCheck } from "../visibility/check";

/** Visibility Check (SEO + AI readiness) and the Full Site Check (Visibility + Shield on one visit). No AI. */
export const visibility = new Hono<AppEnv>();

async function take(c: Context<AppEnv>, kind: QuotaKind): Promise<{ checks: QuotaCheck[] } | { error: Response }> {
  const checks = quotaChecks(await requesterOf(c), kind, c.var.config.limits);
  if (!checks.length || checks[0]!.limit <= 0) return { error: fail(c, 403, "Sign in to run site checks.") };
  const result = await consumeQuota(c.env.DB, kind, checks, utcDay());
  if (!result.ok) {
    const reset = new Date(nextUtcMidnight()).toISOString().slice(11, 16);
    return { error: fail(c, 429, `You have used all ${result.failed.limit} ${QUOTA_LABELS[kind].toLowerCase()} for today. It resets at 00:00 UTC (${reset} UTC).`) };
  }
  return { checks };
}

async function run(c: Context<AppEnv>, full: boolean) {
  const body = await readJson(c);
  const url = typeof body?.url === "string" ? body.url.trim().slice(0, 2000) : "";
  if (!url) return fail(c, 400, "Give the address of the page to check.");
  const kinds: QuotaKind[] = full ? ["visibilityChecks", "shieldChecks"] : ["visibilityChecks"];
  const taken: { kind: QuotaKind; checks: QuotaCheck[] }[] = [];
  for (const kind of kinds) {
    const result = await take(c, kind);
    if ("error" in result) {
      for (const item of taken) await refundQuota(c.env.DB, item.kind, item.checks, utcDay());
      return result.error;
    }
    taken.push({ kind, checks: result.checks });
  }
  const { config } = c.var;
  const report = await visibilityCheck(url, {
    db: c.env.DB,
    permissions: (await prefsOf(c.env.DB, ownerKey(c))).permissions,
    testHosts: config.isDev ? (c.env.TEST_FETCH_HOSTS ?? "").split(",").map((host) => host.trim()).filter(Boolean) : [],
    origin: config.primaryOrigin ?? new URL(c.req.url).origin,
    googleApiKey: config.googleApiKey,
    speed: body?.speed !== false,
    full,
  });
  if ("error" in report) {
    for (const item of taken) await refundQuota(c.env.DB, item.kind, item.checks, utcDay());
    return fail(c, 422, report.error);
  }
  return c.json<{ report: VisibilityReport; seal: Seal }>({ report, seal: await sealResult(config.sessionSecret!, "visibility-report", report) });
}

visibility.post("/visibility/check", (c) => run(c, false));
visibility.post("/visibility/full", (c) => run(c, true));
