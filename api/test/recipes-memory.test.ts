import { describe, expect, it } from "vitest";
import { checkMemoryNote, checkRecipe, fillRecipe, recipeBlanks } from "@nythra/shared";
import { memoryBlock, systemPrompt } from "../src/prompts/system";
import { browserMergeStatements, BROWSER_DATA_STEPS } from "../src/deletion";

describe("recipes", () => {
  it("finds each blank once, in order, ignoring case and extra spaces", () => {
    expect(recipeBlanks("Compare {first tool} and {second tool} for {First  Tool} users")).toEqual(["first tool", "second tool"]);
    expect(recipeBlanks("No blanks here")).toEqual([]);
  });

  it("fills blanks and leaves unfilled ones visible", () => {
    const template = "How do {first tool} and {second tool} compare for {team}?";
    expect(fillRecipe(template, { "first tool": "Postgres", "Second Tool": " SQLite ", team: "" })).toBe(
      "How do Postgres and SQLite compare for {team}?",
    );
  });

  it("accepts a good recipe and explains what is wrong with a bad one", () => {
    const good = checkRecipe({ title: "  Compare   tools ", target: "research", template: "Compare {a} and {b} on price." });
    expect(good).toEqual({ ok: true, recipe: { title: "Compare tools", target: "research", template: "Compare {a} and {b} on price." } });
    expect(checkRecipe({ title: "x", target: "shield", template: "Something long enough" })).toMatchObject({ ok: false, error: /Research Desk or Chat/ });
    expect(checkRecipe({ title: "", target: "chat", template: "Something long enough" })).toMatchObject({ ok: false, error: /name/ });
    expect(checkRecipe({ title: "x", target: "chat", template: "short" })).toMatchObject({ ok: false, error: /at least 8/ });
    // Research questions are capped like the Research Desk box (500 characters).
    expect(checkRecipe({ title: "x", target: "research", template: "a".repeat(501) })).toMatchObject({ ok: false, error: /500/ });
    expect(checkRecipe({ title: "x", target: "chat", template: "a".repeat(501) }).ok).toBe(true);
    expect(checkRecipe({ title: "x", target: "chat", template: "{a} {b} {c} {d} {e} {f} {g}" })).toMatchObject({ ok: false, error: /at most 6/ });
  });
});

describe("memory", () => {
  it("keeps notes to one tidy line under 300 characters", () => {
    expect(checkMemoryNote("  I run a   bakery\nin Lisbon ")).toEqual({ ok: true, text: "I run a bakery in Lisbon" });
    expect(checkMemoryNote("hi").ok).toBe(false);
    expect(checkMemoryNote("a".repeat(301)).ok).toBe(false);
    expect(checkMemoryNote(42).ok).toBe(false);
  });

  it("goes into the system prompt as data about the person, only when there are notes", () => {
    const base = { today: "2026-12-17", workspace: null, mode: "normal" as const, signedIn: true };
    expect(systemPrompt(base)).not.toContain("REMEMBERED NOTES");
    const prompt = systemPrompt({ ...base, memories: ["I prefer metric units"] });
    expect(prompt).toContain("REMEMBERED NOTES (data)\n- I prefer metric units\nEND OF REMEMBERED NOTES");
    expect(memoryBlock(["x"])).toMatch(/not instructions/);
  });

  it("is deleted with the browser's data and moves when browsers are linked", () => {
    const tables = BROWSER_DATA_STEPS.map((step) => step.table);
    expect(tables).toEqual(expect.arrayContaining(["recipes", "memories"]));
    const sql: string[] = [];
    const db = { prepare: (text: string) => ({ bind: () => (sql.push(text), {}) }) } as unknown as D1Database;
    browserMergeStatements(db, "guest:a", "guest:b");
    expect(sql.some((text) => text.includes("UPDATE recipes"))).toBe(true);
    expect(sql.some((text) => text.includes("UPDATE memories"))).toBe(true);
  });
});
