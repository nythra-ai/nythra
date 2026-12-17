import { describe, expect, it } from "vitest";
import { compactText, dedupePassages, passageChars, shortenOldTurns, tokens } from "@nythra/shared";
import { findQuote, selectPassages } from "../src/research/evidence";

/** A news page the way the reader extracts it: menus, share buttons and a footer around the article. */
const PAGE = [
  "Skip to content",
  "Home",
  "Menu",
  "Search",
  "----------",
  "City council approves new tram line",
  "Share",
  "Tweet",
  "The council voted 31 to 9 on Tuesday to build a 12-kilometre tram line to the airport.",
  "Construction is expected to start in 2027 and cost 480 million euros, according to the council.",
  "Read more",
  "Subscribe",
  "The council voted 31 to 9 on Tuesday to build a 12-kilometre tram line to the airport.",
  "See the [full decision](https://council.example/decisions/2026/12/tram-line-to-the-airport-final-text.pdf).",
  "Raw link: https://council.example/documents/2026/12/very/long/path/to/the/tram/appendix.pdf",
  "Follow us on Instagram",
  "© 2026 Example News. All rights reserved.",
  "Accept all cookies",
].join("\n");

describe("token saver", () => {
  it("drops page furniture, rules and repeated lines from web pages, and keeps the words of the article", () => {
    const text = compactText(PAGE, { web: true });
    expect(text).not.toMatch(/Skip to content|^Menu$|Subscribe|Instagram|All rights reserved|cookies/m);
    expect(text).not.toContain("-----");
    expect(text.match(/The council voted/g)).toHaveLength(1);
    expect(text).toContain("City council approves new tram line");
    expect(text).toContain("cost 480 million euros, according to the council.");
    // Links keep their words; long addresses are cut to the site.
    expect(text).toContain("See the full decision.");
    expect(text).toContain("https://council.example/…");
    expect(text.length).toBeLessThan(PAGE.length * 0.6);
  });

  it("never changes a kept word, so a quote from compacted text is still found on the original page", () => {
    const compacted = compactText(PAGE, { web: true });
    const quote = "Construction is expected to start in 2027 and cost 480 million euros";
    expect(compacted).toContain(quote);
    expect(findQuote(tokens(PAGE), quote)).not.toBeNull();
    for (const line of compacted.split("\n").filter((row) => !row.includes("…") && !row.startsWith("See the"))) expect(PAGE).toContain(line);
  });

  it("keeps every line of a file, including repeated rows, and only tidies spaces and rules", () => {
    const csv = "Order,Region,Amount\nORD-1,North,  10\nORD-1,North,  10\n|---|---|\nMenu";
    expect(compactText(csv)).toBe("Order,Region,Amount\nORD-1,North, 10\nORD-1,North, 10\nMenu");
  });

  it("drops a passage that repeats an earlier one, as when two sites run the same article", () => {
    const article = "The council voted 31 to 9 on Tuesday to build a 12-kilometre tram line to the airport, with construction expected in 2027.";
    const passages = [
      { source: 1, text: article },
      { source: 2, text: `${article} Reporting by the wire service.` },
      { source: 3, text: "Opponents said the airport line would take money from bus routes in the east of the city, which carry more riders." },
    ];
    expect(dedupePassages(passages).map((passage) => passage.source)).toEqual([1, 3]);
  });

  it("sends fewer characters to the report writer for the same pages", () => {
    const sources = [1, 2, 3].map((id) => ({ id, title: `Page ${id}`, text: `${PAGE}\n${"Unrelated sidebar headline about football results.\n".repeat(20)}` }));
    const questions = ["When will the tram line to the airport be built and what will it cost?"];
    const before = passageChars(selectPassages(sources, questions, 14_000));
    const compacted = sources.map((source) => ({ ...source, text: compactText(source.text, { web: true }) }));
    const after = passageChars(dedupePassages(selectPassages(compacted, questions, 11_000)));
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThan(before);
  });

  it("shortens long older chat turns and keeps the last six messages whole", () => {
    const long = `${"First paragraph of a long earlier answer. ".repeat(20)}\n\n${"Second paragraph. ".repeat(80)}`;
    const turns = [
      { role: "user" as const, content: "Explain the budget." },
      { role: "assistant" as const, content: long },
      ...Array.from({ length: 6 }, (_, index) => ({ role: index % 2 ? ("assistant" as const) : ("user" as const), content: index === 5 ? long : `Turn ${index}` })),
    ];
    const out = shortenOldTurns(turns);
    expect(out[1]!.content.length).toBeLessThan(1400);
    expect(out[1]!.content).toContain("[Shortened by Nythra's token saver: this earlier answer was longer.]");
    expect(out[0]).toBe(turns[0]);
    expect(out[7]!.content).toBe(long);
  });
});
