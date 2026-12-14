import { Hono } from "hono";
import type { Seal } from "@nythra/shared";
import { sealResult } from "../library/seal";
import type { Context } from "hono";
import { injectionReport } from "@nythra/shared";
import type { ShieldReport } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { requesterOf } from "../lib/gateway";
import { fail, readJson } from "../lib/http";
import { consumeQuota, quotaChecks, refundQuota, QUOTA_LABELS } from "../lib/quota";
import { nextUtcMidnight, utcDay } from "../lib/time";
import { readPage } from "../research/fetch-page";
import { siteCheck } from "../sitecheck/check";
import { quantumSshCheck, quantumTlsCheck } from "../quantum/check";
import { remoteMcpCheck } from "../mcp/remote";
import { prefsOf } from "../tasks/store";
import { ownerKey } from "../lib/owner";

/**
 * Shield v1: passive, defensive checks. The server does what the browser cannot (reading another
 * site's headers and DNS, reading a page); dependencies, secrets and CI/CD files are checked in
 * the browser and only count against the daily allowance here.
 */
export const shield = new Hono<AppEnv>();

/** Takes one of today's Shield checks. Returns an error response, or the checks to refund. */
async function takeCheck(c: Context<AppEnv>) {
  const requester = await requesterOf(c);
  const checks = quotaChecks(requester, "shieldChecks", c.var.config.limits);
  if (!checks.length || checks[0]!.limit <= 0) return { error: fail(c, 403, "Sign in to run Shield checks.") };
  const result = await consumeQuota(c.env.DB, "shieldChecks", checks, utcDay());
  if (!result.ok) {
    const reset = new Date(nextUtcMidnight()).toISOString().slice(11, 16);
    return { error: fail(c, 429, `You have used all ${result.failed.limit} ${QUOTA_LABELS.shieldChecks.toLowerCase()} for today. It resets at 00:00 UTC (${reset} UTC).`) };
  }
  return { checks };
}

function testHosts(c: Context<AppEnv>): string[] {
  return c.var.config.isDev ? (c.env.TEST_FETCH_HOSTS ?? "").split(",").map((host) => host.trim()).filter(Boolean) : [];
}

function urlFrom(body: Record<string, unknown> | null): string | null {
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  return url && url.length <= 2000 ? url : null;
}

shield.post("/shield/site-check", async (c) => {
  const url = urlFrom(await readJson(c));
  if (!url) return fail(c, 400, "Give the address of the site to check.");
  const taken = await takeCheck(c);
  if ("error" in taken) return taken.error;
  const permissions = (await prefsOf(c.env.DB, ownerKey(c))).permissions;
  const report = await siteCheck(url, { testHosts: testHosts(c), permissions });
  if ("error" in report) {
    await refundQuota(c.env.DB, "shieldChecks", taken.checks, utcDay());
    return fail(c, 422, report.error);
  }
  return c.json<{ report: ShieldReport; seal: Seal }>({ report, seal: await sealResult(c.var.config.sessionSecret!, "shield-report", report) });
});

/** Prompt Injection Scanner for a page: reads it like Research Desk does and reports what the shield found. */
shield.post("/shield/scan-page", async (c) => {
  const url = urlFrom(await readJson(c));
  if (!url) return fail(c, 400, "Give the address of the page to scan.");
  const taken = await takeCheck(c);
  if ("error" in taken) return taken.error;
  const permissions = (await prefsOf(c.env.DB, ownerKey(c))).permissions;
  const target = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  const page = await readPage(target, { db: c.env.DB, permissions, testHosts: testHosts(c), minChars: 1 });
  if (!page.ok) {
    await refundQuota(c.env.DB, "shieldChecks", taken.checks, utcDay());
    return fail(c, 422, page.reason);
  }
  const report = injectionReport(page.finalUrl, { text: page.text, findings: page.findings }, "No hidden or visible instructions for AI were found on this page.");
  return c.json<{ report: ShieldReport; seal: Seal }>({ report, seal: await sealResult(c.var.config.sessionSecret!, "shield-report", report) });
});

/**
 * Quantum Readiness: which key exchange a server's TLS or SSH offers. A few connections that stop
 * at the server's first reply (see api/src/quantum/).
 */
for (const [path, run] of [
  ["/shield/quantum-tls", quantumTlsCheck],
  ["/shield/quantum-ssh", quantumSshCheck],
] as const) {
  shield.post(path, async (c) => {
    const body = await readJson(c);
    const host = typeof body?.host === "string" ? body.host.trim() : "";
    if (!host || host.length > 300) return fail(c, 400, "Give the host to check, like example.com.");
    const taken = await takeCheck(c);
    if ("error" in taken) return taken.error;
    const permissions = (await prefsOf(c.env.DB, ownerKey(c))).permissions;
    const report = await run(host, { testHosts: testHosts(c), permissions, db: c.env.DB });
    if ("error" in report) {
      await refundQuota(c.env.DB, "shieldChecks", taken.checks, utcDay());
      return fail(c, 422, report.error);
    }
    return c.json<{ report: ShieldReport; seal: Seal }>({ report, seal: await sealResult(c.var.config.sessionSecret!, "shield-report", report) });
  });
}

/** Remote MCP Check: list a remote MCP server's tools (never call one) and check them. */
shield.post("/shield/mcp-remote", async (c) => {
  const url = urlFrom(await readJson(c));
  if (!url) return fail(c, 400, "Give the address of the MCP server, often ending in /mcp.");
  const taken = await takeCheck(c);
  if ("error" in taken) return taken.error;
  const permissions = (await prefsOf(c.env.DB, ownerKey(c))).permissions;
  const report = await remoteMcpCheck(url, { db: c.env.DB, permissions, testHosts: testHosts(c) });
  if ("error" in report) {
    await refundQuota(c.env.DB, "shieldChecks", taken.checks, utcDay());
    return fail(c, 422, report.error);
  }
  return c.json<{ report: ShieldReport; seal: Seal }>({ report, seal: await sealResult(c.var.config.sessionSecret!, "shield-report", report) });
});

/** A check that runs in the browser (dependencies) takes one of today's checks; nothing about it is sent. */
shield.post("/shield/start", async (c) => {
  const body = await readJson(c);
  if (body?.kind !== "dependencies") return fail(c, 400, "Unknown check.");
  const taken = await takeCheck(c);
  if ("error" in taken) return taken.error;
  return c.json({ ok: true });
});
