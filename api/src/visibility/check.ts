import { buildReport } from "@nythra/shared";
import type { TaskPermissions, VisibilityReport } from "@nythra/shared";
import { withDeadline } from "../lib/deadline";
import { openableUrl, politeSlot, robotsFor } from "../research/fetch-page";
import { parseRobots, robotsAllows } from "../research/robots";
import { securityReport, visit } from "../sitecheck/check";
import type { Fetched } from "./analyze";
import { aiAccess, aiFindings, fixKit, schemaItems, seoFindings } from "./analyze";
import { pageFacts } from "./facts";
import { speedFindings, speedOf } from "./speed";

/**
 * Visibility Check for one page, as a polite crawler: robots.txt first (a page it forbids is not
 * read), at most one request per second per host, and an honest User-Agent with a link explaining
 * the bot. No AI model is called anywhere. A Full Site Check adds Shield's analysis of the same visit.
 */

export type VisibilityOptions = {
  db: D1Database;
  permissions: TaskPermissions;
  testHosts: string[];
  /** Public address of this Nythra, for the link in the User-Agent. */
  origin: string | null;
  googleApiKey: string | null;
  speed: boolean;
  full: boolean;
};

export function crawlerAgent(origin: string | null): string {
  return origin ? `NythraBot/1.0 (+${origin}/bot)` : "NythraBot/1.0 (Visibility Check; follows robots.txt)";
}

async function getText(url: string, agent: string, db: D1Database, host: string): Promise<Fetched> {
  try {
    await politeSlot(db, host, Date.now);
    return await withDeadline(async (signal) => {
      const response = await fetch(url, { signal, redirect: "follow", headers: { "User-Agent": agent } });
      const body = response.ok ? (await response.text()).slice(0, 2_000_000) : "";
      if (!response.ok) await response.body?.cancel();
      return { status: response.status, body };
    }, 10_000);
  } catch {
    return { status: null, body: "" };
  }
}

export async function visibilityCheck(input: string, options: VisibilityOptions): Promise<VisibilityReport | { error: string }> {
  const start = /^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`;
  const target = openableUrl(start, options.testHosts);
  if (!target) return { error: `${input} is not a public web address.` };
  const agent = crawlerAgent(options.origin);

  // robots.txt first: a page it forbids to Nythra is not read at all.
  const robotsBody = await robotsFor({ db: options.db }, target.origin, target.host);
  const startPath = new URL(target.url);
  if (!robotsAllows(parseRobots(robotsBody), startPath.pathname + startPath.search)) {
    return { error: "This site's robots.txt asks bots not to read this page, so Nythra did not check it." };
  }
  const robots: Fetched = await getText(`${target.origin}/robots.txt`, agent, options.db, target.host);

  await politeSlot(options.db, target.host, Date.now);
  const page = await visit(target.url, { testHosts: options.testHosts, permissions: options.permissions, withBody: true, agent });
  if ("error" in page) return page;
  if (!(page.headers["content-type"] ?? "").includes("html")) return { error: `The address answered with ${page.headers["content-type"] ?? "no content type"}, not an HTML page.` };
  const facts = await withDeadline(() => pageFacts(page.body ?? ""), 8000).catch(() => null);
  if (!facts) return { error: "The page could not be read." };
  const final = new URL(page.finalUrl);

  const sitemapUrl = [...(robots.status === 200 ? robots.body : "").matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((match) => match[1]!)[0] ?? `${final.origin}/sitemap.xml`;
  const sitemapTarget = openableUrl(sitemapUrl, options.testHosts);
  // A sitemap address Nythra may not open (a private or development host) is reported as unreadable.
  const sitemap = sitemapTarget
    ? { url: sitemapTarget.url, ...(await getText(sitemapTarget.url, agent, options.db, sitemapTarget.host)) }
    : { url: sitemapUrl, status: null, body: "" };
  const llms = await getText(`${final.origin}/llms.txt`, agent, options.db, final.host);

  const inputs = { finalUrl: page.finalUrl, chain: page.chain, headers: page.headers, facts, robots, sitemap, llms };
  const seo = seoFindings(inputs);
  const schema = schemaItems(facts);
  const aiBots = aiAccess(robots.status === 200 ? robots.body : null, final.pathname + final.search);
  const ai = aiFindings(aiBots, llms);
  const speed = options.speed ? await speedOf(page.finalUrl, options.googleApiKey) : { available: false as const, reason: "Speed was not requested for this check." };
  const findings = [...seo.findings, ...schema.findings, ...ai.findings, ...speedFindings(speed)];
  const notes = [...seo.notes, `Read as ${agent}, one page, following robots.txt.`];
  if (speed.available && speed.fieldNote) notes.push(speed.fieldNote);
  const report = buildReport("visibility", page.finalUrl, findings, [...seo.passed, ...ai.passed], notes);
  const security = options.full ? await securityReport(page, { testHosts: options.testHosts, permissions: options.permissions, agent }) : null;
  return { ...report, speed, aiBots, schema: schema.items, fixKit: fixKit(inputs, findings), security };
}
