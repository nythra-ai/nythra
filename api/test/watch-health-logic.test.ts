import { describe, expect, it } from "vitest";
import { parseWatcherRequest } from "../src/watchers/config";
import { findingsSummary } from "../src/watchers/health";

describe("health and dependency watchers", () => {
  it("accepts a site to keep an eye on, and refuses what is not public", () => {
    expect(parseWatcherRequest({ kind: "site-health", site: "example.com", schedule: "weekly" }, 5)).toEqual({
      kind: "site-health",
      name: "Health: example.com",
      schedule: "weekly",
      config: { site: "https://example.com/" },
    });
    expect(parseWatcherRequest({ kind: "site-health", site: "localhost", schedule: "weekly" }, 5)).toBeTypeOf("string");
  });

  it("keeps only well-formed packages with exact versions, once each", () => {
    const draft = parseWatcherRequest(
      {
        kind: "dependencies",
        schedule: "weekly",
        source: "package-lock.json",
        packages: [
          { name: "lodash", version: "4.17.20" },
          { name: "lodash", version: "4.17.20" },
          { name: "@scope/pkg", version: "1.0.0-beta.1" },
          { name: "bad name!", version: "1.0.0" },
          { name: "range", version: "^1.0.0" },
        ],
      },
      5,
    );
    if (typeof draft === "string") throw new Error(draft);
    expect(draft.config).toEqual({ packages: [{ name: "lodash", version: "4.17.20" }, { name: "@scope/pkg", version: "1.0.0-beta.1" }], source: "package-lock.json" });
    expect(draft.name).toBe("Dependencies: package-lock.json");
    expect(parseWatcherRequest({ kind: "dependencies", schedule: "weekly", packages: [] }, 5)).toBeTypeOf("string");
  });

  it("writes the change from the lines, grades first", () => {
    const summary = findingsSummary("site-health", [
      { target: "https://example.com/", added: ["Visibility grade C", "SEO: The page has no title (high)"], removed: ["Visibility grade A", "Security: No HSTS (medium)"] },
    ]);
    expect(summary).toBe("- Visibility grade went from A to C.\n**New problems:**\n- SEO: The page has no title (high)\n**Fixed:**\n- Security: No HSTS (medium)");
    const deps = findingsSummary("dependencies", [{ target: "dependencies", added: ["lodash@4.17.20: GHSA-xxxx"], removed: [] }], new Map([["GHSA-xxxx", "Prototype pollution"]]));
    expect(deps).toBe("**New advisories:**\n- lodash@4.17.20: GHSA-xxxx: Prototype pollution");
  });
});
