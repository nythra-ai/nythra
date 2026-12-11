import { describe, expect, it } from "vitest";
import { STARTS_WITH_EMOJI, blend, contrastRatio, gradientColors, isLargeText, isPurple, parseColor, toHex } from "../src/lib/studio/color";
import { prepareHtml } from "../src/lib/studio/slop";
import { SLOP_RULES } from "../src/lib/studio/slop-rules";

describe("color math", () => {
  it("parses computed colors", () => {
    expect(parseColor("rgb(124, 58, 237)")).toEqual({ r: 124, g: 58, b: 237, a: 1 });
    expect(parseColor("rgba(0, 0, 0, 0.3)")).toEqual({ r: 0, g: 0, b: 0, a: 0.3 });
    expect(parseColor("rgb(0 0 0 / 50%)")).toEqual({ r: 0, g: 0, b: 0, a: 0.5 });
    expect(parseColor("#abc")).toEqual({ r: 170, g: 187, b: 204, a: 1 });
    expect(parseColor("transparent")?.a).toBe(0);
    expect(parseColor("var(--x)")).toBeNull();
  });

  it("matches WCAG reference ratios", () => {
    const white = parseColor("#ffffff")!;
    expect(contrastRatio(parseColor("#000000")!, white)).toBeCloseTo(21, 5);
    expect(contrastRatio(white, white)).toBe(1);
    // Known values: #767676 is the lightest gray that passes 4.5:1 on white; #777777 just fails.
    expect(contrastRatio(parseColor("#767676")!, white)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(parseColor("#777777")!, white)).toBeLessThan(4.5);
    expect(contrastRatio(parseColor("#777777")!, white).toFixed(2)).toBe("4.48");
  });

  it("blends transparent colors over the background", () => {
    const mixed = blend(parseColor("rgba(0, 0, 0, 0.3)")!, parseColor("#ffffff")!);
    expect(toHex(mixed)).toBe("#b3b3b3");
    expect(mixed.a).toBe(1);
  });

  it("tells emoji icons from text symbols", () => {
    for (const text of ["🚀 Fast", "✨ Smart", "🔒 Secure", "❤️ Love"]) expect(STARTS_WITH_EMOJI.test(text), text).toBe(true);
    for (const text of ["© Flowly", "® Brand", "™ Mark", "1 item", "# Title", "Fast 🚀"]) expect(STARTS_WITH_EMOJI.test(text), text).toBe(false);
  });

  it("knows large text and purple", () => {
    expect(isLargeText(24, 400)).toBe(true);
    expect(isLargeText(19, 700)).toBe(true);
    expect(isLargeText(19, 400)).toBe(false);
    expect(isPurple(parseColor("#7c3aed")!)).toBe(true);
    expect(isPurple(parseColor("#a855f7")!)).toBe(true);
    expect(isPurple(parseColor("#0b57d0")!)).toBe(false);
    expect(isPurple(parseColor("#777777")!)).toBe(false);
    expect(gradientColors("linear-gradient(135deg, rgb(124, 58, 237), rgb(79, 70, 229))").map(toHex)).toEqual(["#7c3aed", "#4f46e5"]);
  });
});

describe("Slop Check preparation and rules", () => {
  it("removes scripts, handlers and refresh, and adds a base address", () => {
    const html = prepareHtml(`<html><head><meta http-equiv="refresh" content="0;url=x"></head><body onload="x()"><script>alert(1)</script><img src="a.png" onerror='y()'></body></html>`, "https://example.com/page");
    expect(html).not.toMatch(/script|onload|onerror|refresh/i);
    expect(html).toContain('<head><base href="https://example.com/page">');
  });

  it("every rule explains why and how to fix", () => {
    for (const rule of Object.values(SLOP_RULES)) {
      expect(rule.why.length).toBeGreaterThan(20);
      expect(rule.fix.length).toBeGreaterThan(20);
    }
  });
});
