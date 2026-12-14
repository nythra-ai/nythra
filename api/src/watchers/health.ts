import type { TaskPermissions, WatchedPackage, WatcherTargetChange } from "@nythra/shared";
import { withDeadline } from "../lib/deadline";
import { visibilityCheck } from "../visibility/check";

/**
 * Drift Watch and Security Watch: watchers whose snapshot is a list of findings rather than page
 * text, so the usual line diff reports what newly went wrong and what got fixed. No AI model is
 * involved: the summary is written from the lines themselves.
 */

export type HealthOptions = { db: D1Database; permissions: TaskPermissions; testHosts: string[]; origin: string | null };

/** Drift Watch: one Full Site Check (Visibility + Shield, one visit, no speed test) as sorted lines. */
export async function healthSnapshot(url: string, options: HealthOptions): Promise<{ content: string; title: string } | { error: string }> {
  const report = await visibilityCheck(url, { ...options, googleApiKey: null, speed: false, full: true });
  if ("error" in report) return report;
  const lines = [
    `Visibility grade ${report.grade}`,
    ...(report.security ? [`Security grade ${report.security.grade}`] : []),
    ...report.findings.filter((finding) => finding.severity !== "info").map((finding) => `SEO: ${finding.title} (${finding.severity})`),
    ...(report.security?.findings ?? []).filter((finding) => finding.severity !== "info").map((finding) => `Security: ${finding.title} (${finding.severity})`),
  ];
  const grades = lines.filter((line) => / grade [A-F]$/.test(line));
  const rest = [...new Set(lines.filter((line) => !/ grade [A-F]$/.test(line)))].sort();
  return { content: [...grades, ...rest].join("\n"), title: report.target };
}

const OSV_BATCH = "https://api.osv.dev/v1/querybatch";

/** Security Watch: the known advisories for these exact versions, as sorted "name@version: ID" lines. */
export async function advisoriesSnapshot(packages: WatchedPackage[]): Promise<{ content: string; count: number } | { error: string }> {
  try {
    const body = await withDeadline(async (signal) => {
      const response = await fetch(OSV_BATCH, {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ queries: packages.map((item) => ({ package: { name: item.name, ecosystem: "npm" }, version: item.version })) }),
      });
      if (!response.ok) throw new Error(`OSV.dev answered HTTP ${response.status}`);
      return (await response.json()) as { results?: { vulns?: { id: string }[] }[] };
    }, 20_000);
    const lines = new Set<string>();
    (body.results ?? []).forEach((result, index) => {
      const item = packages[index];
      if (!item) return;
      for (const vuln of result.vulns ?? []) lines.add(`${item.name}@${item.version}: ${vuln.id}`);
    });
    return { content: [...lines].sort().join("\n"), count: lines.size };
  } catch (problem) {
    return { error: problem instanceof Error && problem.message !== "deadline" ? problem.message : "OSV.dev did not answer in time." };
  }
}

/** Short titles for new advisories, from OSV.dev (at most eight lookups). */
export async function advisoryTitles(ids: string[]): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  for (const id of ids.slice(0, 8)) {
    try {
      const vuln = await withDeadline(async (signal) => {
        const response = await fetch(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`, { signal });
        return response.ok ? ((await response.json()) as { summary?: string; details?: string }) : null;
      }, 8_000);
      const title = (vuln?.summary || vuln?.details || "").replace(/\s+/g, " ").trim();
      if (title) titles.set(id, title.length > 140 ? `${title.slice(0, 137)}…` : title);
    } catch {
      // Without a title the ID still says enough.
    }
  }
  return titles;
}

/** The summary of a change, written from the lines (Markdown). Pure. */
export function findingsSummary(kind: "site-health" | "dependencies", changes: WatcherTargetChange[], titles: Map<string, string> = new Map()): string {
  const added = changes.flatMap((change) => change.added);
  const removed = changes.flatMap((change) => change.removed);
  const label = (line: string) => {
    if (kind !== "dependencies") return line;
    const id = line.split(": ").pop() ?? "";
    return titles.has(id) ? `${line}: ${titles.get(id)}` : line;
  };
  const grades = (lines: string[]) => lines.filter((line) => / grade [A-F]$/.test(line));
  const gradeChange = grades(added).map((line) => {
    const before = grades(removed).find((old) => old.split(" grade ")[0] === line.split(" grade ")[0]);
    return before ? `${line.split(" grade ")[0]} grade went from ${before.slice(-1)} to ${line.slice(-1)}.` : `${line}.`;
  });
  const newOnes = added.filter((line) => !/ grade [A-F]$/.test(line));
  const fixed = removed.filter((line) => !/ grade [A-F]$/.test(line));
  const parts: string[] = [];
  if (gradeChange.length) parts.push(...gradeChange.map((line) => `- ${line}`));
  if (newOnes.length) parts.push(kind === "dependencies" ? "**New advisories:**" : "**New problems:**", ...newOnes.slice(0, 15).map((line) => `- ${label(line)}`));
  if (fixed.length) parts.push(kind === "dependencies" ? "**No longer listed:**" : "**Fixed:**", ...fixed.slice(0, 15).map((line) => `- ${line}`));
  return parts.join("\n");
}
