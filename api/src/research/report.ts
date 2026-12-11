import type { ReportClaim, ReportSource, ResearchReport } from "@nythra/shared";
import { checkClaim } from "./evidence";

/**
 * The report: the model's draft (claims with citations and quotes) checked against the text of
 * the pages that were really read. Pure, unit tested.
 */

export type DraftClaim = { text: string; sources: number[]; quote: string };
export type ReportDraft = { title: string; summary: string; sections: { heading: string; claims: DraftClaim[] }[] };

/** A source as read in a "Read sources" step. */
export type ReadSource = {
  id: number;
  url: string;
  title: string;
  publishedAt: string | null;
  accessedAt: string;
  text: string;
};

const clip = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/**
 * Parses JSON that may have been cut off (the model hit its length limit): tries the text as it
 * is, then shorter versions ending at a closing brace, with the missing brackets added.
 */
export function parseCutJson(text: string): unknown {
  const start = text.indexOf("{");
  if (start < 0) return null;
  const body = text.slice(start);
  try {
    return JSON.parse(body.slice(0, body.lastIndexOf("}") + 1));
  } catch {
    // fall through to repair
  }
  let tries = 0;
  for (let end = body.lastIndexOf("}"); end > 0 && tries < 80; end = body.lastIndexOf("}", end - 1), tries++) {
    const prefix = body.slice(0, end + 1);
    const stack: string[] = [];
    let inString = false;
    let escaped = false;
    for (const char of prefix) {
      if (inString) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') inString = false;
      } else if (char === '"') inString = true;
      else if (char === "{" || char === "[") stack.push(char === "{" ? "}" : "]");
      else if (char === "}" || char === "]") stack.pop();
    }
    if (inString) continue;
    try {
      return JSON.parse(prefix + stack.reverse().join(""));
    } catch {
      // try a shorter prefix
    }
  }
  return null;
}

/** Reads the model's JSON reply (even if it was cut off). Null if it is not a usable report. */
export function parseReportDraft(reply: string): ReportDraft | null {
  const raw = parseCutJson(reply);
  if (!raw || typeof raw !== "object") return null;
  const value = raw as { title?: unknown; summary?: unknown; sections?: unknown };
  if (!Array.isArray(value.sections)) return null;
  const sections: ReportDraft["sections"] = [];
  for (const section of (value.sections as unknown[]).slice(0, 8)) {
    const entry = section as { heading?: unknown; claims?: unknown };
    if (!Array.isArray(entry?.claims)) continue;
    const claims: DraftClaim[] = [];
    for (const claim of (entry.claims as unknown[]).slice(0, 12)) {
      const item = claim as { text?: unknown; sources?: unknown; quote?: unknown };
      const text = clip(item?.text, 600);
      if (!text) continue;
      const sources = Array.isArray(item.sources)
        ? [...new Set((item.sources as unknown[]).filter((id): id is number => Number.isInteger(id) && (id as number) > 0))].slice(0, 5)
        : [];
      claims.push({ text, sources, quote: clip(item.quote, 400) });
    }
    if (claims.length) sections.push({ heading: clip(entry.heading, 120) || "Findings", claims });
  }
  if (!sections.length) return null;
  return { title: clip(value.title, 160) || "Research report", summary: clip(value.summary, 1200), sections };
}

/**
 * Checks every claim against the sources it cites, then numbers the cited sources 1, 2, 3…
 * in the order they are first cited. Citations of sources that were never read are dropped.
 */
export function buildReport(question: string, draft: ReportDraft, read: ReadSource[]): ResearchReport {
  const byId = new Map(read.map((source) => [source.id, source]));
  const numbering = new Map<number, number>();
  const number = (id: number) => {
    if (!numbering.has(id)) numbering.set(id, numbering.size + 1);
    return numbering.get(id)!;
  };

  let verifiedCount = 0;
  let unconfirmedCount = 0;
  const sections = draft.sections.map((section) => ({
    heading: section.heading,
    claims: section.claims.map((claim): ReportClaim => {
      const cited = claim.sources.filter((id) => byId.has(id));
      const check = checkClaim({ ...claim, sources: cited }, (id) => byId.get(id)?.text ?? null);
      if (check.verified) verifiedCount++;
      else unconfirmedCount++;
      return {
        text: claim.text,
        sources: cited.map(number),
        verified: check.verified,
        evidence: check.evidence ? { source: number(check.evidence.source), excerpt: check.evidence.excerpt } : null,
      };
    }),
  }));

  const sources: ReportSource[] = [...numbering.entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([id, shown]) => {
      const source = byId.get(id)!;
      return { id: shown, url: source.url, title: source.title, accessedAt: source.accessedAt, publishedAt: source.publishedAt };
    });

  return { question, title: draft.title, summary: draft.summary, sections, sources, verifiedCount, unconfirmedCount };
}

/** The report as Markdown (shown as the task result and used for the Markdown export). */
export function reportMarkdown(report: ResearchReport): string {
  const lines = [`# ${report.title}`, "", `**Question:** ${report.question}`, ""];
  if (report.summary) lines.push(report.summary, "");
  lines.push(
    `_${report.verifiedCount} verified · ${report.unconfirmedCount} couldn't confirm. “Verified” means the cited page contains the claim; Nythra checked the text itself._`,
    "",
  );
  for (const section of report.sections) {
    lines.push(`## ${section.heading}`, "");
    for (const claim of section.claims) {
      const citations = claim.sources.map((id) => `[${id}]`).join("");
      lines.push(`- ${claim.text}${citations ? ` ${citations}` : ""} — ${claim.verified ? "**Verified**" : "**Couldn't confirm**"}`);
    }
    lines.push("");
  }
  if (report.sources.length) {
    lines.push("## Sources", "");
    for (const source of report.sources) {
      lines.push(`${source.id}. [${source.title.replace(/[[\]]/g, "")}](${source.url}) — accessed ${source.accessedAt.slice(0, 10)}${source.publishedAt ? `, published ${source.publishedAt.slice(0, 10)}` : ""}`);
    }
  }
  return lines.join("\n").trim();
}
