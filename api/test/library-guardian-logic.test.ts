import { describe, expect, it } from "vitest";
import { LIMITS } from "@nythra/shared";
import { afterApproval, approvalProblem, effectiveStatus, executeProblem, limitChanges, maskEmail, mergePatch } from "../src/guardian/logic";
import type { ProposalRow } from "../src/guardian/logic";
import { readConfig } from "../src/lib/config";
import { applyOverrides, decryptSecret, encryptSecret } from "../src/lib/overrides";
import { renderItemPage } from "../src/library/render";
import { canonicalJson, checkSeal, contentHash, sealResult, signItem, verifyItem } from "../src/library/seal";
import { contentProblem } from "../src/routes/library";
import { incidentsFrom, workspaceStates } from "../src/routes/status";

const SECRET = "unit-test-secret-that-is-long-enough-000";
const RULES = LIMITS.guardians;

describe("seals and signatures", () => {
  it("hashes the same value the same way whatever the key order", async () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 3, c: null }] })).toBe('{"a":[2,{"c":null,"d":3}],"b":1}');
    expect(await contentHash({ a: 1, b: 2 })).toBe(await contentHash({ b: 2, a: 1 }));
  });

  it("accepts an untouched sealed result and rejects a changed one", async () => {
    const report = { grade: "A", score: 96, findings: [] };
    const seal = await sealResult(SECRET, "shield-report", report, 1000);
    expect(await checkSeal(SECRET, "shield-report", report, seal)).toBe(1000);
    expect(await checkSeal(SECRET, "shield-report", { ...report, grade: "F" }, seal)).toBeNull();
    expect(await checkSeal(SECRET, "visibility-report", report, seal)).toBeNull();
    expect(await checkSeal(SECRET, "shield-report", report, { at: 1001, sig: seal.sig })).toBeNull();
    expect(await checkSeal("another-secret-that-is-also-long-000000", "shield-report", report, seal)).toBeNull();
  });

  it("verifies a stored item only while content, hash and signature agree", async () => {
    const content = { question: "q", sections: [], sources: [] };
    const fields = { id: "item1", userId: "u1", kind: "research-report", origin: "server", producedAt: 5, contentHash: await contentHash(content) };
    const signature = await signItem(SECRET, fields);
    const stored = { ...fields, content: canonicalJson(content), signature };
    expect(await verifyItem(SECRET, stored)).toBe(true);
    expect(await verifyItem(SECRET, { ...stored, content: canonicalJson({ ...content, question: "edited" }) })).toBe(false);
    expect(await verifyItem(SECRET, { ...stored, origin: "browser" })).toBe(false);
    expect(await verifyItem(SECRET, { ...stored, content: "{not json" })).toBe(false);
  });
});

describe("Library content checks and the share page", () => {
  it("refuses content that is not the right kind of result", () => {
    expect(contentProblem("shield-report", { kind: "site", target: "x", findings: [], score: 1, grade: "A" })).toBeNull();
    expect(contentProblem("design-review", { overall: 1 })).not.toBeNull();
    expect(contentProblem("file-answer", [])).not.toBeNull();
    expect(contentProblem("slop-check", null)).not.toBeNull();
  });

  it("escapes everything and keeps only http(s) links", () => {
    const html = renderItemPage({
      kind: "research-report",
      title: '<img src=x onerror="alert(1)">',
      origin: "browser",
      producedAt: 0,
      createdAt: 0,
      verified: true,
      content: { question: "<script>alert(1)</script>", summary: "s", sections: [{ heading: "h", claims: [{ text: "c", sources: [1], verified: false }] }], sources: [{ id: 1, url: "javascript:alert(1)", title: "bad link" }] },
    });
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('content="noindex,nofollow"');
    expect(html).toContain("Unedited · verified");
  });

  it("says plainly when content is not verified", () => {
    const html = renderItemPage({ kind: "slop-check", title: "t", origin: "browser", producedAt: 0, createdAt: 0, verified: false, content: {} });
    expect(html).not.toContain("Unedited · verified");
    expect(html).toContain("Not verified");
  });
});

const row = (partial: Partial<ProposalRow> = {}): ProposalRow => ({
  id: "p1",
  action: "set-limits",
  params: "{}",
  summary: "s",
  proposed_by: "admin@x.test",
  approvals: "[]",
  status: "pending",
  created_at: 0,
  approved_at: null,
  unlock_at: null,
  closed_at: null,
  closed_by: null,
  result: null,
  ...partial,
});
const GUARDIANS = ["g1@x.test", "g2@x.test", "g3@x.test"];

describe("guardian rules", () => {
  it("needs two different guardians, not the proposer, not twice", () => {
    expect(approvalProblem(row(), "someone@x.test", GUARDIANS, 1, RULES)).toMatch(/Only guardians/);
    expect(approvalProblem(row({ proposed_by: "g1@x.test" }), "g1@x.test", GUARDIANS, 1, RULES)).toMatch(/proposed this/);
    expect(approvalProblem(row({ approvals: JSON.stringify([{ email: "g2@x.test", at: 1 }]) }), "g2@x.test", GUARDIANS, 2, RULES)).toMatch(/already/);
    expect(approvalProblem(row(), "g1@x.test", GUARDIANS, 1, RULES)).toBeNull();
  });

  it("starts the 24-hour timelock at the second approval; Unpause runs at once", () => {
    expect(afterApproval("set-limits", 1, 100, RULES)).toEqual({ status: "pending", unlockAt: null, runNow: false });
    expect(afterApproval("set-limits", 2, 100, RULES)).toEqual({ status: "approved", unlockAt: 100 + 24 * 3_600_000, runNow: false });
    expect(afterApproval("unpause", 2, 100, RULES)).toEqual({ status: "approved", unlockAt: 100, runNow: true });
  });

  it("refuses to run before the timelock ends, and expires stale proposals", () => {
    const unlockAt = 1_000_000;
    expect(executeProblem(row(), 0, RULES)).toMatch(/approvals first/);
    expect(executeProblem(row({ status: "approved", unlock_at: unlockAt }), unlockAt - 1, RULES)).toMatch(/timelock/);
    expect(executeProblem(row({ status: "approved", unlock_at: unlockAt }), unlockAt, RULES)).toBeNull();
    expect(effectiveStatus(row(), 8 * 86_400_000, RULES)).toBe("expired");
    expect(approvalProblem(row(), "g1@x.test", GUARDIANS, 8 * 86_400_000, RULES)).toMatch(/no longer/);
  });

  it("only accepts changes to existing numeric limits", () => {
    expect(limitChanges(LIMITS, { aiBudgetUsdPerDay: 3, user: { messagesPerDay: 40 } })).toEqual({
      changes: [
        { path: "aiBudgetUsdPerDay", from: LIMITS.aiBudgetUsdPerDay, to: 3 },
        { path: "user.messagesPerDay", from: LIMITS.user.messagesPerDay, to: 40 },
      ],
    });
    expect(limitChanges(LIMITS, { nope: 1 })).toHaveProperty("error");
    expect(limitChanges(LIMITS, { aiBudgetUsdPerDay: -1 })).toHaveProperty("error");
    expect(limitChanges(LIMITS, { aiBudgetUsdPerDay: "3" })).toHaveProperty("error");
    expect(limitChanges(LIMITS, { aiBudgetUsdPerDay: LIMITS.aiBudgetUsdPerDay })).toEqual({ error: "Nothing would change." });
    expect(mergePatch({ user: { messagesPerDay: 40 } }, { user: { researchPerDay: 6 } })).toEqual({ user: { messagesPerDay: 40, researchPerDay: 6 } });
    expect(maskEmail("person@example.com")).toBe("p*****@example.com");
  });
});

describe("overrides", () => {
  it("encrypts keys so they round-trip only with the same secret", async () => {
    const stored = await encryptSecret(SECRET, "sk-or-v1-abcdef0123456789");
    expect(stored).not.toContain("abcdef");
    expect(await decryptSecret(SECRET, stored)).toBe("sk-or-v1-abcdef0123456789");
    expect(await decryptSecret("another-secret-that-is-also-long-000000", stored)).toBeNull();
  });

  it("applies limits, admins and keys on top of the environment", async () => {
    const base = readConfig({ APP_VERSION: "t", SESSION_SECRET: SECRET, ADMIN_EMAILS: "old@x.test", OPENROUTER_API_KEY: "env-key" });
    const next = await applyOverrides(
      base,
      [
        { key: "override:limits", value: JSON.stringify({ aiBudgetUsdPerDay: 3 }) },
        { key: "override:admins", value: JSON.stringify(["New@X.test"]) },
        { key: "override:key:OPENROUTER_API_KEY", value: await encryptSecret(SECRET, "new-key-0123456789") },
      ],
      {},
    );
    expect(next.limits.aiBudgetUsdPerDay).toBe(3);
    expect(next.limits.user.messagesPerDay).toBe(LIMITS.user.messagesPerDay);
    expect(next.adminEmails).toEqual(["new@x.test"]);
    expect(next.openRouterKey).toBe("new-key-0123456789");
  });
});

describe("public status", () => {
  it("derives each workspace's state from Pause, budget mode and keys", () => {
    const all = { ai: true, search: true, google: true, marketData: true };
    expect(workspaceStates(false, "normal", all).every((item) => item.state === "operational")).toBe(true);
    const paused = workspaceStates(true, "normal", all);
    expect(paused.find((item) => item.id === "research")!.state).toBe("unavailable");
    expect(paused.find((item) => item.id === "shield")!.state).toBe("operational");
    expect(paused.find((item) => item.id === "studio")!.note).toMatch(/Slop Check works/);
    expect(workspaceStates(false, "low-power", all).find((item) => item.id === "research")!.state).toBe("degraded");
    expect(workspaceStates(false, "normal", { ...all, google: false }).find((item) => item.id === "visibility")!.state).toBe("degraded");
    const noPrices = workspaceStates(false, "normal", { ...all, marketData: false }).find((item) => item.id === "trade")!;
    expect(noPrices.state).toBe("degraded");
    expect(noPrices.note).toMatch(/CSV files, your own data key and the public records work/);
    expect(paused.find((item) => item.id === "trade")!.state).toBe("operational");
  });

  it("pairs Pause and Unpause into incidents and lists budget days that ran out", () => {
    const incidents = incidentsFrom(
      [
        { action: "admin.pause", created_at: Date.UTC(2026, 11, 1, 10) },
        { action: "admin.unpause", created_at: Date.UTC(2026, 11, 1, 12) },
        { action: "admin.pause", created_at: Date.UTC(2026, 11, 3, 9) },
      ],
      [
        { day: "2026-12-02", spent_usd: 2.01 },
        { day: "2026-12-04", spent_usd: 0.5 },
      ],
      2,
    );
    expect(incidents.map((item) => [item.kind, item.start.slice(0, 13), item.end?.slice(0, 13) ?? null])).toEqual([
      ["paused", "2026-12-03T09", null],
      ["low-power", "2026-12-02T00", "2026-12-03T00"],
      ["paused", "2026-12-01T10", "2026-12-01T12"],
    ]);
  });
});

describe("reports", () => {
  it("checks the kind, the length and the link before storing a report", async () => {
    const { reportProblem } = await import("../src/routes/reports");
    expect(reportProblem({ kind: "broken", details: "The PDF export opens an empty file." })).toMatchObject({ kind: "broken", url: null, contact: null });
    expect(reportProblem({ kind: "nope", details: "The PDF export opens an empty file." })).toHaveProperty("error");
    expect(reportProblem({ kind: "broken", details: "too short" })).toHaveProperty("error");
    expect(reportProblem({ kind: "broken", details: "x".repeat(4001) })).toHaveProperty("error");
    expect(reportProblem({ kind: "shared-link", details: "This shared page is a phishing copy.", url: "javascript:alert(1)" })).toHaveProperty("error");
    expect(reportProblem({ kind: "shared-link", details: "This shared page is a phishing copy.", url: "https://nythra.example/s/abc" })).toMatchObject({ url: "https://nythra.example/s/abc" });
  });
});
