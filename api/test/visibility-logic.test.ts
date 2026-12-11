import { describe, expect, it } from "vitest";
import { parseRobots, robotsAllows } from "../src/research/robots";
import { aiAccess, aiFindings, fixKit, schemaItems, seoFindings, siteLinks, validateLlmsTxt, validateSitemap } from "../src/visibility/analyze";
import type { Inputs } from "../src/visibility/analyze";
import type { PageFacts } from "../src/visibility/facts";
import { crawlerAgent } from "../src/visibility/check";
import { fieldMetrics } from "../src/visibility/speed";

const facts = (partial: Partial<PageFacts> = {}): PageFacts => ({
  lang: "en",
  titles: ["Example pricing – Example Ltd"],
  metaDescription: "Plans and prices for Example Ltd's project tools, from a free starter plan to teams with shared folders.",
  canonicals: ["https://example.org/pricing"],
  metaRobots: null,
  viewport: true,
  headings: [
    { level: 1, text: "Pricing" },
    { level: 2, text: "Plans" },
  ],
  images: [{ src: "/logo.png", alt: "Example logo" }],
  links: [
    { href: "/", text: "Home" },
    { href: "/blog", text: "Blog" },
    { href: "https://other.example/", text: "Partner" },
    { href: "/pricing#team", text: "Team" },
  ],
  hreflang: [],
  og: { "og:title": "Pricing", "og:description": "Plans and prices", "og:image": "https://example.org/og.png" },
  twitter: {},
  jsonLd: [JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", name: "Example Ltd", url: "https://example.org" })],
  microdata: [],
  textChars: 2400,
  scripts: 2,
  externalScripts: 1,
  appRoot: null,
  noscriptText: "",
  ...partial,
});

const inputs = (partial: Partial<Inputs> = {}): Inputs => ({
  finalUrl: "https://example.org/pricing",
  chain: [{ url: "https://example.org/pricing", status: 200 }],
  headers: {},
  facts: facts(),
  robots: { status: 200, body: "User-agent: *\nAllow: /\nSitemap: https://example.org/sitemap.xml" },
  sitemap: { url: "https://example.org/sitemap.xml", status: 200, body: '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.org/pricing</loc></url></urlset>' },
  llms: { status: 200, body: "# Example\n\n> Tools for projects.\n\n## Pages\n\n- [Pricing](https://example.org/pricing)\n" },
  ...partial,
});

const ids = (list: { id: string }[]) => list.map((item) => item.id).sort();

describe("SEO basics", () => {
  it("passes a well-made page", () => {
    const result = seoFindings(inputs());
    expect(result.findings).toEqual([]);
    expect(result.passed).toContain("One h1: “Pricing”.");
    expect(result.notes[0]).toContain("JavaScript is not run");
  });

  it("finds the problems of a badly made page, with evidence", () => {
    const bad = inputs({
      chain: [
        { url: "http://example.org/old", status: 302 },
        { url: "https://example.org/pricing", status: 200 },
      ],
      headers: { "x-robots-tag": "noindex" },
      facts: facts({
        lang: null,
        titles: [],
        metaDescription: null,
        canonicals: ["https://staging.example.net/pricing"],
        viewport: false,
        headings: [
          { level: 1, text: "A" },
          { level: 1, text: "B" },
          { level: 3, text: "C" },
        ],
        images: [{ src: "/a.png", alt: null }, { src: "/b.png", alt: "" }],
        og: {},
        hreflang: [{ lang: "de", href: "/de/pricing" }],
        textChars: 40,
        appRoot: "root",
      }),
      robots: { status: 200, body: "User-agent: *\nDisallow: /pricing" },
      sitemap: { url: "https://example.org/sitemap.xml", status: 404, body: "" },
    });
    expect(ids(seoFindings(bad).findings)).toEqual(
      [
        "title-missing",
        "description-missing",
        "canonical-other-host",
        "noindex",
        "h1-multiple",
        "heading-skip",
        "img-alt",
        "lang-missing",
        "viewport-missing",
        "redirect-chain",
        "robots-blocks-page",
        "robots-no-sitemap",
        "sitemap-missing",
        "hreflang-relative",
        "og-missing",
        "js-rendering-gap",
      ].sort(),
    );
    const altFinding = seoFindings(bad).findings.find((item) => item.id === "img-alt")!;
    expect(altFinding.title).toBe("1 image has no alt text");
    expect(altFinding.evidence).toBe("/a.png");
  });

  it("validates sitemaps and llms.txt", () => {
    expect(validateSitemap(inputs().sitemap!.body)).toEqual([]);
    expect(validateSitemap("<html></html>")).toEqual(["it does not start with <urlset> or <sitemapindex>"]);
    expect(validateSitemap('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>/relative</loc></url></urlset>')[0]).toContain("not an absolute URL");
    expect(validateLlmsTxt(inputs().llms.body)).toEqual([]);
    expect(validateLlmsTxt("<!doctype html><html>")).toContain("it is an HTML page, not Markdown");
  });
});

describe("structured data", () => {
  it("validates JSON-LD types and their required properties", () => {
    const { items, findings } = schemaItems(
      facts({
        jsonLd: [
          JSON.stringify({ "@context": "https://schema.org", "@graph": [{ "@type": "WebSite", name: "X", url: "https://x.org" }, { "@type": "Article", headline: "Hi" }] }),
          "{ not json",
        ],
        microdata: ["https://schema.org/Product"],
      }),
    );
    expect(items.map((item) => `${item.type}:${item.valid}`)).toEqual(["WebSite:true", "Article:false", "(invalid JSON):false", "Product:true"]);
    expect(ids(findings)).toEqual(["jsonld-Article-0", "jsonld-invalid-1"]);
    expect(findings.find((item) => item.id === "jsonld-Article-0")!.evidence).toBe("missing author; missing datePublished");
    expect(schemaItems(facts({ jsonLd: [] })).findings[0]!.id).toBe("schema-missing");
  });
});

describe("AI readiness", () => {
  it("reads which AI bots robots.txt lets in", () => {
    const bots = aiAccess("User-agent: GPTBot\nDisallow: /\n\nUser-agent: PerplexityBot\nDisallow: /pricing\n\nUser-agent: *\nAllow: /", "/pricing");
    const blocked = bots.filter((bot) => !bot.allowed).map((bot) => bot.token);
    expect(blocked).toEqual(["GPTBot", "PerplexityBot"]);
    const result = aiFindings(bots, { status: 404, body: "" });
    expect(ids(result.findings)).toEqual(["ai-search-blocked", "llms-missing"]);
    expect(result.findings.find((item) => item.id === "ai-search-blocked")!.severity).toBe("info");
  });
});

describe("Fix Kit", () => {
  const broken = inputs({
    facts: facts({ jsonLd: [], og: {} }),
    robots: { status: 404, body: "" },
    sitemap: { url: "https://example.org/sitemap.xml", status: 404, body: "" },
    llms: { status: 404, body: "" },
  });
  const findings = [...seoFindings(broken).findings, ...schemaItems(broken.facts).findings, ...aiFindings(aiAccess(null, "/pricing"), broken.llms).findings];
  const kit = fixKit(broken, findings);
  const file = (name: string) => kit.find((item) => item.name === name)!.content;

  it("makes the files the findings call for", () => {
    expect(kit.map((item) => item.name).sort()).toEqual(["llms.txt", "meta-tags.html", "robots.txt", "sitemap.xml", "structured-data.json"]);
  });

  it("makes files that pass validation, filled only from the page", () => {
    const robots = parseRobots(file("robots.txt"));
    expect(robotsAllows(robots, "/pricing")).toBe(true);
    expect(file("robots.txt")).toContain("Sitemap: https://example.org/sitemap.xml");
    expect(validateSitemap(file("sitemap.xml"))).toEqual([]);
    expect(file("sitemap.xml")).toContain("<loc>https://example.org/blog</loc>");
    expect(file("sitemap.xml")).not.toContain("other.example");
    expect(validateLlmsTxt(file("llms.txt"))).toEqual([]);
    const jsonLd = JSON.parse(file("structured-data.json")) as { "@context": string; "@graph": { "@type": string; name: string }[] };
    expect(jsonLd["@context"]).toBe("https://schema.org");
    expect(jsonLd["@graph"].map((node) => node["@type"])).toEqual(["WebSite", "WebPage"]);
    expect(file("meta-tags.html")).toContain('<link rel="canonical" href="https://example.org/pricing">');
    // Nothing invented: no image URL when the page has none, a marked placeholder instead.
    expect(file("meta-tags.html")).toContain("<!-- Add an absolute 1200×630 image URL: -->");
  });

  it("lists same-site links once, without fragments or files", () => {
    expect(siteLinks(facts({ links: [{ href: "/a#x", text: "A" }, { href: "/a", text: "A again" }, { href: "/file.pdf", text: "PDF" }] }), "https://example.org/", 10).map((item) => item.url)).toEqual(["https://example.org/", "https://example.org/a"]);
  });
});

describe("speed and crawler identity", () => {
  it("rates real-user metrics with Google's thresholds", () => {
    expect(
      fieldMetrics({ metrics: { largest_contentful_paint: { percentiles: { p75: 2300 } }, interaction_to_next_paint: { percentiles: { p75: 350 } }, cumulative_layout_shift: { percentiles: { p75: "0.31" } } } }).map((metric) => `${metric.value}:${metric.rating}`),
    ).toEqual(["2.3 s:good", "350 ms:needs-improvement", "0.31:poor"]);
  });

  it("names Nythra and links the explanation in the User-Agent", () => {
    expect(crawlerAgent("https://nythra.example")).toBe("NythraBot/1.0 (+https://nythra.example/bot)");
  });
});
