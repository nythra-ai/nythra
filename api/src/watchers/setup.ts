import { MODELS } from "@nythra/shared";
import type { TaskEstimate, TaskResource, TrailEntry } from "@nythra/shared";
import { sha256Hex, randomToken } from "../lib/crypto";
import { tavilySearch } from "../lib/tavily";
import { readPage } from "../research/fetch-page";
import type { ResearchStepContext } from "../research/steps";
import type { StepResult } from "../tasks/engine";
import { NO_COST, gateFor } from "../tasks/engine";
import type { PlannedStep } from "../tasks/plan";
import { parseInput } from "../tasks/store";
import type { WatcherDraft } from "./config";
import { SCHEDULE_MS } from "./config";
import { advisoriesSnapshot, healthSnapshot } from "./health";
import { BRIEFING_ARTICLES, BRIEFING_TOKENS, snapshotTarget } from "./briefing";
import { normalizeSnapshot } from "./normalize";
import { targetsOf } from "./store";

/**
 * Creating a watcher is a task with a plan: check robots.txt and take a first snapshot of each
 * page (or of the news), then switch the watcher on. Nothing is watched before Approve.
 */

export type WatcherInput = { draft: WatcherDraft };

/** Output of a first-snapshot step. */
type Snapshot = { target: string; content: string; hash: string; title: string };

export const SUMMARY_TOKENS = 400;

export function watcherSteps(draft: WatcherDraft): PlannedStep[] {
  const steps: PlannedStep[] = [];
  if ("topic" in draft.config) {
    const web: TaskResource = { kind: "web", query: draft.config.topic };
    steps.push({
      title: `Search the news for “${draft.config.topic}”`,
      detail: "Notes the articles there are today, so later checks report only new ones.",
      action: "watch-news",
      resources: [web],
      usesAi: false,
      optional: false,
      instruction: null,
      ref: 0,
    });
  } else if ("site" in draft.config) {
    const url = draft.config.site;
    const host = new URL(url).hostname;
    steps.push({
      title: `Take a first health check of ${host}`,
      detail: `Runs a Full Site Check of ${url} (SEO, AI crawler access and security headers, after checking robots.txt and your site permissions). Later checks report what newly went wrong and what got fixed.`,
      action: "watch-health",
      resources: [{ kind: "site", url, host }],
      usesAi: false,
      optional: false,
      instruction: null,
      ref: 0,
    });
  } else if ("topics" in draft.config) {
    draft.config.topics.forEach((topic, index) => {
      steps.push({
        title: `Search the news for “${topic}”`,
        detail: "Checks that the news search finds articles on this topic. Nothing is noted as seen, so the first briefing covers this week's news.",
        action: "watch-briefing",
        resources: [{ kind: "web", query: topic }],
        usesAi: false,
        optional: false,
        instruction: null,
        ref: index,
      });
    });
  } else if ("packages" in draft.config) {
    const count = draft.config.packages.length;
    steps.push({
      title: `Look up today's advisories for ${count} package${count === 1 ? "" : "s"}`,
      detail: `Asks OSV.dev which known vulnerabilities affect these exact versions (from ${draft.config.source}). Later checks report only new advisories.`,
      action: "watch-deps",
      resources: [],
      usesAi: false,
      optional: false,
      instruction: null,
      ref: 0,
    });
  } else {
    draft.config.urls.forEach((url, index) => {
      const host = new URL(url).hostname;
      steps.push({
        title: `Take a first snapshot of ${host}`,
        detail: `Reads ${url}${"selector" in draft.config && draft.config.selector ? ` (only “${draft.config.selector}”)` : ""}, after checking robots.txt and your site permissions.`,
        action: "watch-snapshot",
        resources: [{ kind: "site", url, host }],
        usesAi: false,
        optional: false,
        instruction: null,
        ref: index,
      });
    });
  }
  steps.push({
    title: "Start watching",
    detail:
      "topics" in draft.config
        ? `The first briefing is written within about 15 minutes, then ${draft.schedule === "daily" ? "every day" : "every week"}. Nythra writes short lines from the new articles; each one cites an article and is checked against its text before it reaches your inbox.`
        : "urls" in draft.config || "topic" in draft.config
          ? `Checks ${draft.schedule === "daily" ? "every day" : "every week"}. When something meaningful changes, Nythra summarizes the change and adds it to your inbox.`
          : `Checks ${draft.schedule === "daily" ? "every day" : "every week"}, without any AI. When something changes, the new and fixed items go to your inbox.`,
    action: "watch-activate",
    resources: [],
    usesAi: false,
    optional: false,
    instruction: null,
    ref: null,
  });
  return steps;
}

/** Setup costs nothing; a later check costs an AI summary only when something changed (and never for health or dependency watchers). */
export function watcherEstimate(draft?: WatcherDraft): TaskEstimate {
  if (draft && ("site" in draft.config || "packages" in draft.config)) return { aiCalls: 0, costUsd: 0, maxCostUsd: 0, quota: 1, perCheckUsd: 0 };
  if (draft && "topics" in draft.config) {
    // Up to 12 compacted articles of 1,500 characters in, one briefing out.
    const model = MODELS.default;
    const perCheck = (((BRIEFING_ARTICLES.total * BRIEFING_ARTICLES.chars) / 4 + 600) * model.inputPerMillion + BRIEFING_TOKENS * model.outputPerMillion) / 1_000_000;
    return { aiCalls: 0, costUsd: 0, maxCostUsd: 0, quota: 1, perCheckUsd: Math.round(perCheck * 10000) / 10000 };
  }
  const model = MODELS.default;
  const perCheck = (1300 * model.inputPerMillion + SUMMARY_TOKENS * model.outputPerMillion) / 1_000_000;
  return { aiCalls: 0, costUsd: 0, maxCostUsd: 0, quota: 1, perCheckUsd: Math.round(perCheck * 10000) / 10000 };
}

export function watcherSources(draft: WatcherDraft): TaskResource[] {
  if ("topic" in draft.config) return [{ kind: "web", query: draft.config.topic }];
  if ("site" in draft.config) return [{ kind: "site", url: draft.config.site, host: new URL(draft.config.site).hostname }];
  if ("packages" in draft.config) return [];
  if ("topics" in draft.config) return draft.config.topics.map((topic) => ({ kind: "web" as const, query: topic }));
  return draft.config.urls.map((url) => ({ kind: "site" as const, url, host: new URL(url).hostname }));
}

export function testHostsOf(context: ResearchStepContext): string[] {
  if (!context.config.isDev) return [];
  return (context.ctx.env.TEST_FETCH_HOSTS ?? "")
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean);
}

export async function watcherSetupStep(context: ResearchStepContext): Promise<StepResult> {
  const { ctx, config, task, row, steps, permissions } = context;
  const { draft } = parseInput(task) as unknown as WatcherInput;

  if (row.action === "watch-snapshot") {
    const url = "urls" in draft.config ? draft.config.urls[row.ref ?? 0] : undefined;
    if (!url) return { kind: "failed", error: "This step has no address.", ...NO_COST };
    const page = await readPage(url, {
      db: ctx.env.DB,
      permissions,
      testHosts: testHostsOf(context),
      selector: "selector" in draft.config ? (draft.config.selector ?? undefined) : undefined,
      minChars: 20,
    });
    if (!page.ok) {
      const trail: TrailEntry[] = [{ kind: "rejected", url, reason: page.reason }];
      // robots.txt and site permissions are hard limits: the watcher is not created.
      if (/robots\.txt|permissions|public web address/i.test(page.reason)) return { kind: "blocked", error: `${page.reason} The watcher was not created.`, trail };
      return { kind: "failed", error: page.reason, trail, ...NO_COST };
    }
    const content = normalizeSnapshot(page.text);
    const snapshot: Snapshot = { target: url, content, hash: await sha256Hex(content), title: page.title };
    return {
      kind: "done",
      output: JSON.stringify(snapshot),
      summary: `First snapshot of “${page.title}” (${content.length.toLocaleString("en-US")} characters).`,
      trail: [{ kind: "read", url: page.finalUrl, title: page.title, chars: content.length }],
      ...NO_COST,
    };
  }

  if (row.action === "watch-health") {
    if (!("site" in draft.config)) return { kind: "failed", error: "This step has no address.", ...NO_COST };
    const url = draft.config.site;
    const result = await healthSnapshot(url, { db: ctx.env.DB, permissions, testHosts: testHostsOf(context), origin: config.primaryOrigin });
    if ("error" in result) {
      const trail: TrailEntry[] = [{ kind: "rejected", url, reason: result.error }];
      if (/robots\.txt|permissions|public web address/i.test(result.error)) return { kind: "blocked", error: `${result.error} The watcher was not created.`, trail };
      return { kind: "failed", error: result.error, trail, ...NO_COST };
    }
    const problems = result.content.split("\n").filter((line) => !/ grade [A-F]$/.test(line)).length;
    const snapshot: Snapshot = { target: url, content: result.content, hash: await sha256Hex(result.content), title: result.title };
    return {
      kind: "done",
      output: JSON.stringify(snapshot),
      summary: `First health check: ${result.content.split("\n").filter((line) => / grade [A-F]$/.test(line)).join(", ")}; ${problems} problem${problems === 1 ? "" : "s"} noted.`,
      trail: [{ kind: "read", url, title: result.title, chars: result.content.length }],
      ...NO_COST,
    };
  }

  if (row.action === "watch-deps") {
    if (!("packages" in draft.config)) return { kind: "failed", error: "This step has no packages.", ...NO_COST };
    const result = await advisoriesSnapshot(draft.config.packages);
    if ("error" in result) return { kind: "failed", error: result.error, ...NO_COST };
    const snapshot: Snapshot = { target: "dependencies", content: result.content, hash: await sha256Hex(result.content), title: draft.config.source };
    return {
      kind: "done",
      output: JSON.stringify(snapshot),
      summary: `${result.count} known advisor${result.count === 1 ? "y" : "ies"} today for ${draft.config.packages.length} packages; later checks report only new ones.`,
      ...NO_COST,
    };
  }

  if (row.action === "watch-news") {
    if (!("topic" in draft.config)) return { kind: "failed", error: "This step has no topic.", ...NO_COST };
    const { cached, response } = await tavilySearch(gateFor(ctx, config, task), "watcher.news", {
      query: draft.config.topic,
      topic: "news",
      timeRange: "week",
      maxResults: 10,
      includeDomains: permissions.allowedSites.slice(0, 20),
      excludeDomains: permissions.blockedSites.slice(0, 20),
    });
    const seen = response.results.map((result) => result.url).filter(Boolean);
    const content = JSON.stringify(seen);
    const snapshot: Snapshot = { target: "news", content, hash: await sha256Hex(content), title: draft.config.topic };
    return {
      kind: "done",
      output: JSON.stringify(snapshot),
      summary: `${seen.length} current article${seen.length === 1 ? "" : "s"} noted; later checks report only new ones.`,
      trail: [{ kind: "search", query: draft.config.topic, results: seen.length, cached }],
      ...NO_COST,
    };
  }

  if (row.action === "watch-briefing") {
    const topic = "topics" in draft.config ? draft.config.topics[row.ref ?? 0] : undefined;
    if (!topic) return { kind: "failed", error: "This step has no topic.", ...NO_COST };
    const { cached, response } = await tavilySearch(gateFor(ctx, config, task), "watcher.briefing", {
      query: topic,
      topic: "news",
      timeRange: "week",
      maxResults: 8,
      includeDomains: permissions.allowedSites.slice(0, 20),
      excludeDomains: permissions.blockedSites.slice(0, 20),
    });
    // Nothing is marked as seen: the first briefing covers this week's articles.
    const content = "[]";
    const snapshot: Snapshot = { target: snapshotTarget(topic), content, hash: await sha256Hex(content), title: topic };
    return {
      kind: "done",
      output: JSON.stringify(snapshot),
      summary: response.results.length
        ? `${response.results.length} article${response.results.length === 1 ? "" : "s"} on this topic this week.`
        : "No articles on this topic this week yet; the briefing will include it when there are.",
      trail: [{ kind: "search", query: topic, results: response.results.length, cached }],
      ...NO_COST,
    };
  }

  if (row.action === "watch-activate") {
    const snapshots = steps
      .filter((step) => step.idx < row.idx && step.status === "done" && step.output)
      .map((step) => JSON.parse(step.output!) as Snapshot);
    if (snapshots.length !== targetsOf(draft.config).length) return { kind: "failed", error: "Not every first snapshot is there.", ...NO_COST };
    const id = randomToken(16);
    const now = Date.now();
    const limit = config.limits.user.activeWatchers;
    const db = ctx.env.DB;
    // A briefing's first edition comes at the next scheduled round (within 15 minutes); others wait a full period.
    const firstRun = "topics" in draft.config ? now : now + SCHEDULE_MS[draft.schedule];
    // The limit is checked in the same statement that adds the watcher.
    const insert = await db
      .prepare(
        `INSERT INTO watchers (id, owner, user_id, name, kind, config, schedule, status, permissions, email_updates, next_run_at, task_id, created_at, updated_at, last_result)
         SELECT ?1, ?13, ?2, ?3, ?4, ?5, ?6, 'active', ?7, ?8, ?9, ?10, ?11, ?11, 'Watching; no check yet'
         WHERE (SELECT COUNT(*) FROM watchers WHERE owner = ?13 AND status = 'active') < ?12`,
      )
      .bind(id, task.user_id, draft.name, draft.kind, JSON.stringify(draft.config), draft.schedule, task.permissions, task.email_updates, firstRun, task.id, now, limit, task.owner)
      .run();
    if (!insert.meta.changes) {
      return { kind: "blocked", error: `You already have ${limit} active watchers. Pause or delete one, then resume this task.` };
    }
    await db.batch(
      snapshots.map((snapshot) =>
        db
          .prepare("INSERT INTO watcher_snapshots (watcher_id, target, content, hash, fetched_at) VALUES (?1, ?2, ?3, ?4, ?5)")
          .bind(id, snapshot.target, snapshot.content, snapshot.hash, now),
      ),
    );
    const next = new Date(now + SCHEDULE_MS[draft.schedule]).toISOString().replace("T", " ").slice(0, 16);
    if ("topics" in draft.config) {
      return {
        kind: "done",
        output: `## Trend Briefing “${draft.name}” is on\n\nThe first briefing reaches your [inbox](/app/inbox) within about 15 minutes, then ${draft.schedule === "daily" ? "one every day" : "one every week"}. Manage it on the [Watchers](/app/watchers?id=${id}) page.`,
        summary: `Trend Briefing “${draft.name}” is on. First briefing within about 15 minutes.`,
        ...NO_COST,
      };
    }
    return {
      kind: "done",
      output: `## Watcher “${draft.name}” is on\n\nIt checks ${draft.schedule === "daily" ? "every day" : "every week"}; the first check is on ${next} UTC. Changes appear in your [inbox](/app/inbox)${task.email_updates ? " and by email" : ""}. Manage it on the [Watchers](/app/watchers?id=${id}) page.`,
      summary: `Watcher “${draft.name}” is on. First check ${next} UTC.`,
      ...NO_COST,
    };
  }
  return { kind: "blocked", error: "This step is not something Nythra knows how to run." };
}
