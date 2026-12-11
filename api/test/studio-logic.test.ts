import { describe, expect, it } from "vitest";
import { DIMENSIONS } from "../src/prompts/design-review";
import { checkImage, parseReview } from "../src/routes/studio";

const PNG_HEAD = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d));
const JPEG_HEAD = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1));

describe("checkImage", () => {
  it("accepts real PNG and JPEG data", () => {
    expect(checkImage(`data:image/png;base64,${PNG_HEAD}AAAA`)).toHaveProperty("dataUrl");
    expect(checkImage(`data:image/jpeg;base64,${JPEG_HEAD}AAAA`)).toHaveProperty("dataUrl");
  });
  it("refuses other types, fake signatures and oversized images", () => {
    expect(checkImage(`data:image/gif;base64,${PNG_HEAD}`)).toHaveProperty("error");
    expect(checkImage(`data:image/svg+xml;base64,${btoa("<svg/>")}`)).toHaveProperty("error");
    expect(checkImage(`data:image/png;base64,${JPEG_HEAD}`)).toEqual({ error: "That file is not really a PNG or JPEG image." });
    expect(checkImage(`data:image/png;base64,${PNG_HEAD}${"A".repeat(6 * 1024 * 1024)}`)).toHaveProperty("error");
    expect(checkImage(42)).toHaveProperty("error");
  });
});

describe("parseReview", () => {
  const reply = (scores: Record<string, number>) =>
    JSON.stringify({
      summary: "A clear hero.",
      dimensions: Object.entries(scores).map(([id, score]) => ({ id, score, reason: `${id} reason` })),
      keep: [{ point: "Strong title", where: "top left" }],
      fix: [{ point: "Raise contrast", where: "paragraph", why: "Hard to read" }, { point: "", where: "nowhere" }],
      quickWins: [{ point: "Bigger button", where: "hero" }],
      uncertain: ["Motion"],
    });

  it("computes the overall score from the owner's weights, not the model", () => {
    const review = parseReview(reply({ concept: 9, hierarchy: 7, typography: 6, color: 8, usability: 5, craft: 4 }), "anthropic/claude-sonnet-5.5")!;
    // (9*30 + 7*20 + 6*15 + 8*15 + 5*10 + 4*10) / 10 = 71
    expect(review.overall).toBe(71);
    expect(review.dimensions.map((d) => [d.id, d.weight])).toEqual(DIMENSIONS.map((d) => [d.id, d.weight]));
    expect(DIMENSIONS.reduce((sum, d) => sum + d.weight, 0)).toBe(100);
    expect(review.fix).toEqual([{ point: "Raise contrast", where: "paragraph", why: "Hard to read" }]);
  });

  it("clamps scores to 1–10 and refuses a reply missing a dimension", () => {
    const review = parseReview(reply({ concept: 14, hierarchy: 0, typography: 6, color: 8, usability: 5, craft: 4 }), "m")!;
    expect(review.dimensions[0]!.score).toBe(10);
    expect(review.dimensions[1]!.score).toBe(1);
    expect(parseReview(reply({ concept: 9, hierarchy: 7, typography: 6, color: 8, usability: 5 }), "m")).toBeNull();
    expect(parseReview("not json", "m")).toBeNull();
  });

  it("reads a reply cut off after the dimensions", () => {
    const full = reply({ concept: 6, hierarchy: 6, typography: 6, color: 6, usability: 6, craft: 6 });
    const cut = full.slice(0, full.indexOf('"quickWins"') + 20);
    expect(parseReview(cut, "m")?.overall).toBe(60);
  });
});
