import { describe, expect, it } from "vitest";
import { LIMITS, MODELS, TASK_TEXT_LIMITS, checkResources, hostMatches, normalizeHost, parsePermissions } from "@nythra/shared";
import type { TaskPermissions } from "@nythra/shared";
import type { Limits } from "../src/lib/config";
import { quotaChecks } from "../src/lib/quota";
import { linkLine, materialFor, plain, titleOf } from "../src/tasks/engine";
import {
  FINAL_INSTRUCTION,
  applyPlanEdit,
  estimatePlan,
  extractLinks,
  isSmallTask,
  publicUrl,
  splitConversation,
  summarizePlan,
} from "../src/tasks/plan";
import type { StepRow } from "../src/tasks/store";
import { isHousekeepingRun } from "../src/tasks/cleanup";

const limits = LIMITS as unknown as Limits;
const open: TaskPermissions = { allowedSites: [], blockedSites: [], onlyMyFiles: false };
const site = (url: string) => ({ kind: "site" as const, url, host: new URL(url).hostname });
const conversation = { kind: "conversation" as const, title: "Chat" };

describe("task permissions", () => {
  it("normalizes host names and rejects anything else", () => {
    expect(normalizeHost("https://WWW.Example.com/path?q=1")).toBe("www.example.com");
    expect(normalizeHost("example.com.")).toBe("example.com");
    expect(normalizeHost("example.com:8080")).toBe("example.com");
    expect(normalizeHost("not a host")).toBeNull();
    expect(normalizeHost("localhost")).toBeNull();
    expect(normalizeHost("")).toBeNull();
  });

  it("matches a site and its subdomains, not look-alikes", () => {
    expect(hostMatches("example.com", "example.com")).toBe(true);
    expect(hostMatches("docs.example.com", "example.com")).toBe(true);
    expect(hostMatches("badexample.com", "example.com")).toBe(false);
    expect(hostMatches("example.com.evil.net", "example.com")).toBe(false);
  });

  it("blocks sites by list, by allow-list and by 'only my files'; the conversation is always the person's own", () => {
    expect(checkResources([conversation, site("https://example.com/")], open)).toEqual({ ok: true });
    expect(checkResources([site("https://news.example.com/a")], { ...open, blockedSites: ["example.com"] }).ok).toBe(false);
    expect(checkResources([site("https://example.org/")], { ...open, allowedSites: ["example.com"] }).ok).toBe(false);
    expect(checkResources([site("https://docs.example.com/")], { ...open, allowedSites: ["example.com"] }).ok).toBe(true);
    const onlyMine = checkResources([site("https://example.com/")], { ...open, onlyMyFiles: true });
    expect(onlyMine.ok).toBe(false);
    expect(onlyMine.ok ? "" : onlyMine.reason).toContain("Only my files");
    expect(checkResources([conversation], { ...open, onlyMyFiles: true })).toEqual({ ok: true });
    // A blocked list beats an allowed list.
    expect(checkResources([site("https://example.com/")], { ...open, allowedSites: ["example.com"], blockedSites: ["example.com"] }).ok).toBe(false);
  });

  it("fails closed on resources it does not understand", () => {
    expect(checkResources([{ kind: "site", url: "x", host: "not valid" }], open).ok).toBe(false);
    expect(checkResources([{ kind: "file" } as never], open).ok).toBe(false);
  });

  it("parses permissions from requests strictly", () => {
    expect(parsePermissions({ allowedSites: ["Example.com", "example.com"], blockedSites: [], onlyMyFiles: false })).toEqual({
      allowedSites: ["example.com"],
      blockedSites: [],
      onlyMyFiles: false,
    });
    expect(parsePermissions({ allowedSites: ["not a site"], blockedSites: [], onlyMyFiles: false })).toBeNull();
    expect(parsePermissions({ allowedSites: [], blockedSites: [] })).toBeNull();
    expect(parsePermissions({ allowedSites: Array.from({ length: 31 }, (_, i) => `s${i}.com`), blockedSites: [], onlyMyFiles: false })).toBeNull();
    expect(parsePermissions(null)).toBeNull();
  });
});

describe("links", () => {
  it("accepts only public http(s) addresses", () => {
    expect(publicUrl("https://example.com/a#b")).toEqual({ url: "https://example.com/a", host: "example.com" });
    for (const bad of ["http://localhost/", "http://127.0.0.1/", "http://10.0.0.1/", "http://router.local/", "ftp://example.com/", "https://user:pw@example.com/", "https://example.com:8443/", "http://[::1]/"]) {
      expect(publicUrl(bad), bad).toBeNull();
    }
  });

  it("finds distinct links in text, without trailing punctuation", () => {
    const links = extractLinks("See https://example.com. Also (https://docs.example.org/x), https://example.com again and http://192.168.1.1/admin.");
    expect(links.map((link) => link.url)).toEqual(["https://example.com/", "https://docs.example.org/x"]);
    const many = Array.from({ length: 9 }, (_, i) => `https://site${i}.com`).join(" ");
    expect(extractLinks(many)).toHaveLength(TASK_TEXT_LIMITS.links);
  });

  it("reads page titles and describes link checks", () => {
    expect(titleOf("<html><head><title> Hello &amp; welcome </title>")).toBe("Hello & welcome");
    expect(titleOf("<p>no title</p>")).toBeNull();
    expect(linkLine({ url: "https://a.com/", finalUrl: "https://a.com/", status: 200, ok: true, title: "A", error: null })).toContain("works");
    expect(linkLine({ url: "https://a.com/", finalUrl: "https://a.com/", status: 404, ok: false, title: null, error: "HTTP 404" })).toContain("could not be opened");
  });
});

describe("plans", () => {
  const turns = (count: number, size: number) =>
    Array.from({ length: count }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: `${i}:${"x".repeat(size)}` }));

  it("splits a conversation into parts, keeping the most recent material", () => {
    const parts = splitConversation(turns(6, 2500), 6000, 60000);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((part) => part.text.length <= 6000)).toBe(true);
    expect(parts[0]!.from).toBe(1);
    expect(parts.at(-1)!.to).toBe(6);
    const long = splitConversation(turns(1, 14000), 6000, 60000);
    expect(long).toHaveLength(3);
    const capped = splitConversation(turns(10, 9000), 6000, 20000);
    expect(capped[0]!.from).toBeGreaterThan(1);
    expect(capped.reduce((sum, part) => sum + part.text.length, 0)).toBeLessThanOrEqual(20000 + 2 * capped.length);
  });

  it("plans parts, optional link checks and a final summary", () => {
    const plan = summarizePlan("Garden", [
      { role: "user", content: "Plan a garden, see https://example.com" },
      { role: "assistant", content: "Use pots." },
    ], limits);
    expect(plan.steps.map((step) => step.action)).toEqual(["summarize-part", "check-link", "final-summary"]);
    expect(plan.steps[1]!.optional).toBe(true);
    expect(plan.steps[2]!.instruction).toBe(FINAL_INSTRUCTION);
    expect(plan.sources).toHaveLength(2);
    expect(() => summarizePlan("Empty", [{ role: "assistant", content: "hi" }], limits)).toThrow();
  });

  it("never plans more steps than allowed", () => {
    const links = Array.from({ length: 5 }, (_, i) => `https://site${i}.com`).join(" ");
    const plan = summarizePlan("Big", [{ role: "user", content: links }, ...turns(40, 5000)], limits);
    expect(plan.steps.length).toBeLessThanOrEqual(LIMITS.tasks.maxSteps);
    expect(isSmallTask(plan.steps, limits)).toBe(false);
  });

  it("estimates a likely and a highest cost from the default model's prices", () => {
    const plan = summarizePlan("Garden", [{ role: "user", content: "x".repeat(4000) }, { role: "assistant", content: "ok" }], limits);
    const estimate = estimatePlan(plan.steps, plan.input);
    expect(estimate.aiCalls).toBe(2);
    expect(estimate.costUsd).toBeGreaterThan(0);
    expect(estimate.maxCostUsd).toBeGreaterThanOrEqual(estimate.costUsd);
    // Output tokens alone set a floor on the highest cost.
    expect(estimate.maxCostUsd).toBeGreaterThanOrEqual(((500 + 900) * MODELS.default.outputPerMillion) / 1_000_000 - 0.0001);
  });

  it("lets Edit remove optional steps and rewrite AI instructions, and nothing else", () => {
    const { steps } = summarizePlan("Garden", [{ role: "user", content: "see https://example.com" }, { role: "assistant", content: "ok" }], limits);
    const kept = applyPlanEdit(steps, { keep: [0, 2], instructions: { "2": "Three bullet points." } });
    expect(Array.isArray(kept) && kept.map((step) => step.action)).toEqual(["summarize-part", "final-summary"]);
    expect(Array.isArray(kept) && kept[1]!.instruction).toBe("Three bullet points.");
    expect(applyPlanEdit(steps, { keep: [1, 2] })).toContain("cannot be removed");
    expect(applyPlanEdit(steps, { keep: [2, 0, 1] })).toContain("reordered");
    expect(applyPlanEdit(steps, { keep: [0, 1, 2, 3] })).toBe("Unknown steps.");
    expect(applyPlanEdit(steps, { instructions: { "1": "Read it" } })).toContain("no instruction");
    expect(applyPlanEdit(steps, { instructions: { "0": "" } })).toContain("Instructions can be");
    expect(applyPlanEdit(steps, { instructions: { "0": "y".repeat(601) } })).toContain("Instructions can be");
  });
});

describe("task engine helpers", () => {
  const row = (partial: Partial<StepRow> & Pick<StepRow, "idx" | "action">): StepRow => ({
    task_id: "t",
    title: "",
    detail: "",
    resources: "[]",
    uses_ai: 1,
    optional: 0,
    instruction: null,
    ref: null,
    status: "done",
    output: null,
    summary: null,
    trail: null,
    error: null,
    model: null,
    tokens_in: 0,
    tokens_out: 0,
    cost_usd: 0,
    attempts: 1,
    started_at: null,
    finished_at: null,
    ...partial,
  });

  it("gives the final step only finished results of earlier steps", () => {
    const input = { conversationTitle: "c", parts: [{ text: "p1", from: 1, to: 2 }, { text: "p2", from: 3, to: 3 }], links: [] };
    const steps = [
      row({ idx: 0, action: "summarize-part", ref: 0, output: "first" }),
      row({ idx: 1, action: "summarize-part", ref: 1, output: "second", status: "failed" }),
      row({ idx: 2, action: "check-link", ref: 0, output: JSON.stringify({ url: "https://a.com/", finalUrl: "https://a.com/", status: 200, ok: true, title: "A", error: null }) }),
      row({ idx: 3, action: "final-summary" }),
    ];
    expect(materialFor(steps[1]!, steps, input)).toBe("p2");
    const material = materialFor(steps[3]!, steps, input);
    expect(material).toContain("Summary of messages 1–2:\nfirst");
    expect(material).not.toContain("second");
    expect(material).toContain("https://a.com/ works");
  });

  it("previews output as one plain line", () => {
    expect(plain("## Summary\n\n**Topic:** garden\n- pots")).toBe("Topic: garden - pots");
    expect(plain("x".repeat(400)).length).toBe(280);
  });

  it("gives tasks their own quota, per browser and per network", () => {
    expect(quotaChecks({ kind: "guest", guestKey: "g", ipKey: "i" }, "tasks", limits)).toEqual([
      { subject: "guest:g", limit: LIMITS.user.tasksPerDay },
      { subject: "ip-guest:i", limit: LIMITS.ip.tasksPerDay },
    ]);
  });
});

describe("workflow instance ids", () => {
  it("always start with a letter, whatever the random task id looks like", async () => {
    const { instanceId } = await import("../src/tasks/store");
    for (const id of ["-abc", "_abc", "abc", "9xY-_z"]) {
      expect(instanceId(id, 2)).toMatch(/^[a-zA-Z][a-zA-Z0-9_-]*$/);
      expect(instanceId(id, 2).length).toBeLessThanOrEqual(100);
    }
  });
});

describe("one cron trigger for both jobs", () => {
  it("does the daily housekeeping only on the 03:00 UTC run", () => {
    const runs = Array.from({ length: 96 }, (_, slot) => Date.UTC(2026, 11, 15, 0, slot * 15));
    expect(runs.filter(isHousekeepingRun).map((at) => new Date(at).toISOString())).toEqual(["2026-12-15T03:00:00.000Z"]);
    // A run that starts a few seconds late still counts.
    expect(isHousekeepingRun(Date.UTC(2026, 11, 15, 3, 0, 7))).toBe(true);
  });
});
