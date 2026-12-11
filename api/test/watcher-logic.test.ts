import { describe, expect, it } from "vitest";
import { parseWatcherRequest } from "../src/watchers/config";
import { detectChange, newArticles, normalizeSnapshot } from "../src/watchers/normalize";
import { watcherEstimate, watcherSteps } from "../src/watchers/setup";
import { targetsOf } from "../src/watchers/store";

const page = (extra: string) =>
  [
    "Pricing",
    "Starter plan: 9 euros a month, up to 3 projects.",
    "Team plan: 29 euros a month, unlimited projects.",
    extra,
  ].join("\n");

describe("snapshots ignore cosmetic changes", () => {
  it("masks dates, times, relative times, counters, copyright years and random tokens", () => {
    const before = normalizeSnapshot(page("Updated: Dec 10, 2026 · 10:42 · 1,204 views · token a8f3c9d2e1b7f6a5c4d3e2f1 · © 2025"));
    const after = normalizeSnapshot(page("Updated: 11 December 2026 · 3:05 pm · 1,318 views · token 9b8c7d6e5f4a3b2c1d0e9f8a · © 2026"));
    expect(before).toBe(after);
    expect(normalizeSnapshot("Posted 3 hours ago\nThe real news")).toBe(normalizeSnapshot("Posted 5 minutes ago\nThe real news"));
    expect(normalizeSnapshot("2026-12-10T09:00:00Z build")).toBe(normalizeSnapshot("2026-12-11T17:30:12Z build"));
  });

  it("drops ad labels and empty lines", () => {
    expect(normalizeSnapshot("Advertisement\n\nSponsored\nHello world\n\n")).toBe("Hello world");
  });

  it("reports a real change, with the lines added and removed", () => {
    const before = normalizeSnapshot(page("Free trial: 14 days."));
    const after = normalizeSnapshot(page("Free trial: 30 days, no card needed."));
    const change = detectChange(before, after);
    expect(change.changed).toBe(true);
    expect(change.removed).toEqual(["Free trial: 14 days."]);
    expect(change.added).toEqual(["Free trial: 30 days, no card needed."]);
  });

  it("does not count a tiny change without real words", () => {
    expect(detectChange("Hello there\nA line", "Hello there\nA line.").changed).toBe(false);
    expect(detectChange("same", "same")).toEqual({ changed: false, added: [], removed: [] });
  });

  it("finds new articles only", () => {
    expect(newArticles(["https://a.example/1"], [{ url: "https://a.example/1", title: "Old" }, { url: "https://a.example/2", title: "New" }])).toEqual([
      { url: "https://a.example/2", title: "New" },
    ]);
  });
});

describe("watcher requests", () => {
  it("accepts a page, adds https and names it after the site", () => {
    const draft = parseWatcherRequest({ kind: "page", urls: ["example.com/pricing"], schedule: "daily", selector: "#prices" }, 5);
    expect(draft).toEqual({ kind: "page", name: "example.com", schedule: "daily", config: { urls: ["https://example.com/pricing"], selector: "#prices" } });
  });

  it("checks counts, addresses, selectors, topics and schedules", () => {
    expect(parseWatcherRequest({ kind: "page", urls: ["a.com", "b.com"], schedule: "daily" }, 5)).toBe("A page watcher follows one address.");
    expect(parseWatcherRequest({ kind: "competitors", urls: ["a.com"], schedule: "weekly" }, 5)).toBe("A competitor watcher follows 2 to 5 addresses.");
    expect(parseWatcherRequest({ kind: "page", urls: ["http://localhost/x"], schedule: "daily" }, 5)).toBe("“http://localhost/x” is not a public web address.");
    expect(parseWatcherRequest({ kind: "page", urls: ["a.com"], schedule: "daily", selector: "<script>" }, 5)).toContain("CSS selector");
    expect(parseWatcherRequest({ kind: "news", topic: "ai", schedule: "daily" }, 5)).toBe("Write a news topic of 3 to 120 characters.");
    expect(parseWatcherRequest({ kind: "news", topic: "solar panels", schedule: "hourly" }, 5)).toBe("Choose daily or weekly checks.");
    // Development test hosts are allowed only when given.
    expect(typeof parseWatcherRequest({ kind: "page", urls: ["http://127.0.0.1:8790/pages/a"], schedule: "daily" }, 5, ["127.0.0.1:8790"])).toBe("object");
  });

  it("plans a snapshot per page, then Start watching; setup costs nothing", () => {
    const draft = parseWatcherRequest({ kind: "competitors", urls: ["a.com", "b.com"], schedule: "weekly" }, 5);
    if (typeof draft === "string") throw new Error(draft);
    expect(watcherSteps(draft).map((step) => step.action)).toEqual(["watch-snapshot", "watch-snapshot", "watch-activate"]);
    expect(targetsOf(draft.config)).toEqual(["https://a.com/", "https://b.com/"]);
    const estimate = watcherEstimate();
    expect(estimate.costUsd).toBe(0);
    expect(estimate.perCheckUsd).toBeGreaterThan(0);
  });
});
