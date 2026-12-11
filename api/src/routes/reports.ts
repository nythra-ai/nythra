import { Hono } from "hono";
import { REPORT_KINDS, REPORT_LIMITS } from "@nythra/shared";
import type { AdminReport, ReportKind } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { auditStatement } from "../lib/audit";
import { randomToken } from "../lib/crypto";
import { fail, readJson } from "../lib/http";
import { NO_OWNER, ownerKey } from "../lib/owner";
import { hitRateLimit } from "../lib/rate-limit";

/** "Report a problem": anyone can send one; admins read and close them. */
export const reports = new Hono<AppEnv>();

const HOUR_MS = 60 * 60 * 1000;
const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\r\n/g, "\n").trim().slice(0, max) : "");

/** Checks a report before it is stored. Pure. */
export function reportProblem(body: Record<string, unknown> | null): { kind: ReportKind; url: string | null; details: string; contact: string | null } | { error: string } {
  const kind = body?.kind;
  if (typeof kind !== "string" || !Object.hasOwn(REPORT_KINDS, kind)) return { error: "Choose what you are reporting." };
  const details = clean(body?.details, REPORT_LIMITS.detailsMax + 1);
  if (details.length < REPORT_LIMITS.detailsMin) return { error: `Describe the problem in at least ${REPORT_LIMITS.detailsMin} characters.` };
  if (details.length > REPORT_LIMITS.detailsMax) return { error: `Keep the description under ${REPORT_LIMITS.detailsMax} characters.` };
  const url = clean(body?.url, REPORT_LIMITS.urlMax) || null;
  if (url && !/^https?:\/\/\S+$/i.test(url)) return { error: "The link must start with http:// or https://." };
  const contact = clean(body?.contact, REPORT_LIMITS.contactMax) || null;
  return { kind: kind as ReportKind, url, details, contact };
}

reports.post("/reports", async (c) => {
  const owner = ownerKey(c);
  if (!owner) return fail(c, 401, NO_OWNER);
  const checked = reportProblem(await readJson(c));
  if ("error" in checked) return fail(c, 400, checked.error);
  const perBrowser = await hitRateLimit(c.env.DB, "report", owner, REPORT_LIMITS.perHour, HOUR_MS);
  const perNetwork = await hitRateLimit(c.env.DB, "report-ip", c.var.ipKey, REPORT_LIMITS.perHour * 3, HOUR_MS);
  if (!perBrowser.allowed || !perNetwork.allowed) return fail(c, 429, "Too many reports in the last hour. Please wait a little.");
  const id = randomToken(9);
  await c.env.DB.prepare("INSERT INTO reports (id, owner, kind, url, details, contact, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(id, owner, checked.kind, checked.url, checked.details, checked.contact, Date.now())
    .run();
  return c.json({ id }, 201);
});

type ReportRow = { id: string; kind: ReportKind; url: string | null; details: string; contact: string | null; created_at: number; handled_at: number | null };

/** For the admin panel (mounted under /admin, which answers 404 to anyone else). */
export const adminReports = new Hono<AppEnv>();

adminReports.get("/reports", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM reports ORDER BY handled_at IS NOT NULL, created_at DESC LIMIT 100").all<ReportRow>();
  return c.json<{ reports: AdminReport[] }>({
    reports: results.map((row) => ({
      id: row.id,
      kind: row.kind,
      url: row.url,
      details: row.details,
      contact: row.contact,
      createdAt: new Date(row.created_at).toISOString(),
      handledAt: row.handled_at ? new Date(row.handled_at).toISOString() : null,
    })),
  });
});

adminReports.post("/reports/:id/handled", async (c) => {
  const id = c.req.param("id");
  const updated = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE reports SET handled_at = ?1 WHERE id = ?2 AND handled_at IS NULL").bind(Date.now(), id),
    auditStatement(c.env.DB, c.var.session!.user.id, "admin.report", id),
  ]);
  if (!updated[0]?.meta.changes) return fail(c, 404, "Not found");
  return c.json({ ok: true });
});
