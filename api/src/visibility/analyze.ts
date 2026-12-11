import { AI_BOTS, REFS } from "@nythra/shared";
import type { AiBotAccess, Finding, FixFile, SchemaItem } from "@nythra/shared";
import { parseRobots, robotsAllows } from "../research/robots";
import type { Hop } from "../sitecheck/analyze";
import type { PageFacts } from "./facts";

/**
 * Visibility analysis: SEO basics, structured data, AI readiness and the Fix Kit, from what a
 * crawler saw. No AI model is involved. Pure, unit tested.
 */

export type Fetched = { status: number | null; body: string };
export type Inputs = {
  finalUrl: string;
  chain: Hop[];
  headers: Record<string, string>;
  facts: PageFacts;
  robots: Fetched;
  sitemap: (Fetched & { url: string }) | null;
  llms: Fetched;
};

const absolute = (href: string, base: string): string | null => {
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
};

/* ---------- SEO basics ---------- */

export function seoFindings(input: Inputs): { findings: Finding[]; passed: string[]; notes: string[] } {
  const { facts, finalUrl } = input;
  const findings: Finding[] = [];
  const passed: string[] = [];
  const notes: string[] = [];
  const page = new URL(finalUrl);

  const title = facts.titles[0] ?? "";
  if (!title) {
    findings.push({ id: "title-missing", title: "The page has no title", severity: "high", evidence: "No <title> element in the HTML.", impact: "Search engines make up a title from the page, and the result is often unclear in search results and browser tabs.", fix: "Add a <title> of about 30–60 characters that says what the page is, with the site name at the end.", refs: [REFS.seoTitle] });
  } else {
    if (title.length > 60) findings.push({ id: "title-long", title: "The title is long", severity: "low", evidence: `<title> (${title.length} characters): ${title}`, impact: "Long titles are cut off in search results.", fix: "Keep the title to about 60 characters, most important words first.", refs: [REFS.seoTitle] });
    else if (title.length < 10) findings.push({ id: "title-short", title: "The title is very short", severity: "low", evidence: `<title>: ${title}`, impact: "A very short title says little about the page in search results.", fix: "Use about 30–60 characters describing the page.", refs: [REFS.seoTitle] });
    else passed.push(`Title: “${title}”.`);
    if (facts.titles.length > 1) findings.push({ id: "title-multiple", title: "The page has more than one title", severity: "low", evidence: facts.titles.map((item) => `<title>${item}</title>`).join(" "), impact: "Crawlers use one of them, not necessarily the one you meant.", fix: "Keep a single <title> in the <head>.", refs: [REFS.seoTitle] });
  }

  const description = facts.metaDescription?.trim() ?? "";
  if (!description) findings.push({ id: "description-missing", title: "No meta description", severity: "medium", evidence: 'No <meta name="description"> in the HTML.', impact: "Search engines pick a snippet from the page text themselves, which may not describe it well.", fix: "Add a meta description of about 120–160 characters summarizing the page.", refs: [REFS.seoSnippet] });
  else if (description.length > 160) findings.push({ id: "description-long", title: "The meta description is long", severity: "low", evidence: `${description.length} characters: ${description.slice(0, 200)}`, impact: "Search results cut descriptions at about 160 characters.", fix: "Shorten it to about 160 characters.", refs: [REFS.seoSnippet] });
  else if (description.length < 50) findings.push({ id: "description-short", title: "The meta description is very short", severity: "low", evidence: description, impact: "A short description leaves room unused in search results.", fix: "Aim for about 120–160 characters.", refs: [REFS.seoSnippet] });
  else passed.push("Meta description is set.");

  const canonicals = facts.canonicals.map((href) => absolute(href, finalUrl)).filter((href): href is string => Boolean(href));
  if (!canonicals.length) findings.push({ id: "canonical-missing", title: "No canonical URL", severity: "low", evidence: 'No <link rel="canonical"> in the HTML.', impact: "If the page is reachable at several addresses (with ?query, with or without www), search engines may split its ranking between them.", fix: `Add <link rel="canonical" href="${finalUrl}">.`, refs: [REFS.seoCanonical] });
  else if (new Set(canonicals).size > 1) findings.push({ id: "canonical-multiple", title: "Several different canonical URLs", severity: "medium", evidence: canonicals.join(" | "), impact: "Conflicting canonicals are ignored by search engines.", fix: "Keep exactly one canonical link.", refs: [REFS.seoCanonical] });
  else if (new URL(canonicals[0]!).host !== page.host) findings.push({ id: "canonical-other-host", title: "The canonical URL points to another host", severity: "medium", evidence: `canonical: ${canonicals[0]} (page: ${finalUrl})`, impact: "Search engines will index the other address instead of this one.", fix: "Point the canonical to this page's own public address (check the site URL setting of your build).", refs: [REFS.seoCanonical] });
  else passed.push(`Canonical: ${canonicals[0]}.`);

  const robotsMeta = `${facts.metaRobots ?? ""}, ${input.headers["x-robots-tag"] ?? ""}`.toLowerCase();
  if (/noindex/.test(robotsMeta)) findings.push({ id: "noindex", title: "The page asks search engines not to index it", severity: "high", evidence: `${facts.metaRobots ? `<meta name="robots" content="${facts.metaRobots}">` : ""} ${input.headers["x-robots-tag"] ? `X-Robots-Tag: ${input.headers["x-robots-tag"]}` : ""}`.trim(), impact: "The page will not appear in search results.", fix: "Remove noindex if the page should be found.", refs: [REFS.seoMetaRobots] });
  else if (/nofollow/.test(robotsMeta)) findings.push({ id: "nofollow", title: "The page asks crawlers not to follow its links", severity: "low", evidence: `robots: ${robotsMeta.replace(/^,\s*|,\s*$/g, "")}`, impact: "Links on this page pass no signal to the pages they point to.", fix: "Remove nofollow unless you mean it.", refs: [REFS.seoMetaRobots] });

  const h1 = facts.headings.filter((heading) => heading.level === 1);
  if (!h1.length) findings.push({ id: "h1-missing", title: "No main heading (h1)", severity: "medium", evidence: facts.headings.length ? `Headings start at h${facts.headings[0]!.level}: “${facts.headings[0]!.text}”` : "No headings in the HTML.", impact: "The main heading tells readers and crawlers what the page is about.", fix: "Add one <h1> with the page's main topic.", refs: [REFS.seoTitle] });
  else if (h1.length > 1) findings.push({ id: "h1-multiple", title: "More than one h1", severity: "low", evidence: h1.map((heading) => `<h1>${heading.text}</h1>`).join(" "), impact: "Several main headings make the page's topic less clear.", fix: "Keep one h1 and use h2/h3 for sections.", refs: [REFS.seoTitle] });
  else passed.push(`One h1: “${h1[0]!.text}”.`);
  for (let index = 1; index < facts.headings.length; index++) {
    const previous = facts.headings[index - 1]!;
    const current = facts.headings[index]!;
    if (current.level > previous.level + 1) {
      findings.push({ id: "heading-skip", title: "Heading levels skip a step", severity: "low", evidence: `h${previous.level} “${previous.text.slice(0, 60)}” is followed by h${current.level} “${current.text.slice(0, 60)}”.`, impact: "Skipped levels make the outline harder to follow for screen readers and crawlers.", fix: `Use h${previous.level + 1} there, or restyle it with CSS instead of changing the level.`, refs: [REFS.seoTitle] });
      break;
    }
  }

  const noAlt = facts.images.filter((image) => image.alt === null);
  if (noAlt.length) findings.push({ id: "img-alt", title: `${noAlt.length} image${noAlt.length === 1 ? " has" : "s have"} no alt text`, severity: "medium", evidence: noAlt.slice(0, 5).map((image) => image.src || "(no src)").join(", "), impact: "Search engines and screen readers cannot tell what these images show.", fix: 'Add alt="…" describing each image (alt="" for purely decorative ones).', refs: [REFS.seoImages] });
  else if (facts.images.length) passed.push(`All ${facts.images.length} images have alt text.`);

  if (!facts.lang) findings.push({ id: "lang-missing", title: "The page does not declare its language", severity: "low", evidence: "<html> has no lang attribute.", impact: "Search engines and screen readers have to guess the language.", fix: 'Add lang to the html element, for example <html lang="en">.', refs: [REFS.seoHreflang] });
  if (!facts.viewport) findings.push({ id: "viewport-missing", title: "No mobile viewport", severity: "medium", evidence: 'No <meta name="viewport"> in the HTML.', impact: "Phones show the desktop layout zoomed out; Google indexes the mobile version first.", fix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.', refs: [REFS.seoMobile] });

  if (input.chain.length > 1) {
    const temporary = input.chain.slice(0, -1).some((hop) => hop.status === 302 || hop.status === 307);
    findings.push({ id: "redirect-chain", title: input.chain.length > 3 ? "A long redirect chain" : "The address redirects", severity: input.chain.length > 3 ? "medium" : temporary ? "low" : "info", evidence: input.chain.map((hop) => `${hop.status} ${hop.url}`).join(" → "), impact: temporary ? "Temporary redirects (302/307) may keep the old address in search results." : "Each redirect slows the first visit a little.", fix: "Link directly to the final address, and use permanent redirects (301/308) for moved pages.", refs: [REFS.seoRedirects] });
  }

  // robots.txt and sitemap.
  const robots = parseRobots(input.robots.status === 200 ? input.robots.body : "");
  if (input.robots.status !== 200) findings.push({ id: "robots-missing", title: "No robots.txt", severity: "low", evidence: input.robots.status === null ? "/robots.txt did not answer." : `/robots.txt answered HTTP ${input.robots.status}.`, impact: "Crawlers may crawl everything, and have no pointer to your sitemap.", fix: "Publish /robots.txt (the Fix Kit has one) with a Sitemap line.", refs: [REFS.seoRobots] });
  else if (!robotsAllows(robots, page.pathname + page.search, "googlebot")) findings.push({ id: "robots-blocks-page", title: "robots.txt blocks search engines from this page", severity: "high", evidence: `robots.txt disallows ${page.pathname} for Googlebot.`, impact: "Search engines will not crawl the page.", fix: "Remove or narrow the Disallow rule that matches this path.", refs: [REFS.seoRobots] });
  else passed.push("robots.txt allows search engines to crawl this page.");
  const sitemapLines = input.robots.status === 200 ? [...input.robots.body.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((match) => match[1]!) : [];
  if (input.robots.status === 200 && !sitemapLines.length) findings.push({ id: "robots-no-sitemap", title: "robots.txt does not point to a sitemap", severity: "low", evidence: "No Sitemap: line in robots.txt.", impact: "Crawlers find new pages more slowly.", fix: `Add "Sitemap: ${page.origin}/sitemap.xml" to robots.txt.`, refs: [REFS.seoSitemap] });

  if (!input.sitemap || input.sitemap.status !== 200) findings.push({ id: "sitemap-missing", title: "No sitemap found", severity: "medium", evidence: input.sitemap ? (input.sitemap.status === null ? `${input.sitemap.url} could not be read (no answer, or not a public address).` : `${input.sitemap.url} answered HTTP ${input.sitemap.status}.`) : "No sitemap address was found.", impact: "Search engines discover pages only by following links.", fix: "Publish sitemap.xml (the Fix Kit has one based on this page's links) and list it in robots.txt.", refs: [REFS.seoSitemap] });
  else {
    const problems = validateSitemap(input.sitemap.body);
    if (problems.length) findings.push({ id: "sitemap-invalid", title: "The sitemap has problems", severity: "medium", evidence: `${input.sitemap.url}: ${problems.join("; ")}`, impact: "Search engines may ignore a broken sitemap.", fix: "Fix the listed problems; the Fix Kit sitemap shows the expected format.", refs: [REFS.seoSitemap] });
    else passed.push(`Sitemap found: ${input.sitemap.url}.`);
  }

  // hreflang
  if (facts.hreflang.length) {
    const relative = facts.hreflang.filter((item) => !/^https?:\/\//.test(item.href));
    if (relative.length) findings.push({ id: "hreflang-relative", title: "hreflang links are not absolute", severity: "low", evidence: relative.map((item) => `${item.lang}: ${item.href}`).join(", "), impact: "hreflang URLs must be absolute or search engines ignore them.", fix: "Use full URLs (https://…) in every hreflang link.", refs: [REFS.seoHreflang] });
    else passed.push(`hreflang is set for ${facts.hreflang.map((item) => item.lang).join(", ")}.`);
  }

  // Open Graph
  const missingOg = ["og:title", "og:description", "og:image"].filter((key) => !facts.og[key]);
  if (missingOg.length) findings.push({ id: "og-missing", title: "Open Graph tags are incomplete", severity: "low", evidence: `Missing: ${missingOg.join(", ")}`, impact: "Links shared in chats and social networks show a poor preview.", fix: "Add og:title, og:description and og:image (an absolute image URL, about 1200×630).", refs: [REFS.openGraph] });
  else if (!/^https?:\/\//.test(facts.og["og:image"]!)) findings.push({ id: "og-image-relative", title: "og:image is not an absolute URL", severity: "low", evidence: `og:image: ${facts.og["og:image"]}`, impact: "Many platforms cannot load a relative preview image.", fix: "Use a full https:// URL for og:image.", refs: [REFS.openGraph] });
  else passed.push("Open Graph title, description and image are set.");

  // JavaScript rendering gap: the first HTML is nearly empty but loads scripts.
  const appLike = facts.appRoot !== null || /enable javascript|requires javascript/i.test(facts.noscriptText);
  if (facts.textChars < 300 && facts.scripts > 0 && appLike) {
    findings.push({
      id: "js-rendering-gap",
      title: "Content appears only after JavaScript runs",
      severity: "high",
      evidence: `The first HTML has ${facts.textChars} characters of text, ${facts.scripts} script${facts.scripts === 1 ? "" : "s"}${facts.appRoot ? ` and an empty app mount point (#${facts.appRoot})` : ""}.`,
      impact: "Google renders JavaScript later and not always fully; most AI crawlers do not run JavaScript at all, so they see an almost empty page.",
      fix: "Render the main content on the server or at build time (server-side rendering or static generation), so it is in the first HTML.",
      refs: [REFS.seoJavascript],
    });
  } else passed.push(`The first HTML already contains the content (${facts.textChars.toLocaleString("en-US")} characters of text).`);
  notes.push("JavaScript is not run during the check (a full browser render is not available on Cloudflare's free plan), so the page is judged by its first HTML, the way most AI crawlers see it.");

  return { findings, passed, notes };
}

/** Basic sitemap checks: the right root element and namespace, absolute <loc> addresses, size limits. */
export function validateSitemap(xml: string): string[] {
  const problems: string[] = [];
  const text = xml.trim();
  if (!/^(<\?xml[^>]*\?>\s*)?<(urlset|sitemapindex)\b/.test(text)) return ["it does not start with <urlset> or <sitemapindex>"];
  if (!/xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/.test(text)) problems.push("the sitemap namespace is missing");
  const root = /<(urlset|sitemapindex)\b/.exec(text)![1]!;
  if (!new RegExp(`</${root}>\\s*$`).test(text)) problems.push(`it does not end with </${root}>`);
  const locs = [...text.matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/g)].map((match) => match[1]!);
  if (!locs.length) problems.push("it lists no <loc> addresses");
  const bad = locs.filter((loc) => !/^https?:\/\/[^\s]+$/.test(loc));
  if (bad.length) problems.push(`${bad.length} <loc> value${bad.length === 1 ? " is" : "s are"} not an absolute URL (${bad.slice(0, 2).join(", ")})`);
  if (locs.length > 50_000) problems.push("it lists more than 50,000 addresses");
  if (/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;)/.test(text)) problems.push("it has an unescaped & (write &amp;)");
  return problems;
}

/* ---------- Structured data ---------- */

/** Properties Google needs (or strongly recommends) for common Schema.org types. */
const REQUIRED: Record<string, string[]> = {
  Organization: ["name", "url"],
  WebSite: ["name", "url"],
  WebPage: ["name"],
  Article: ["headline", "author", "datePublished"],
  NewsArticle: ["headline", "author", "datePublished"],
  BlogPosting: ["headline", "author", "datePublished"],
  Product: ["name"],
  BreadcrumbList: ["itemListElement"],
  FAQPage: ["mainEntity"],
  LocalBusiness: ["name", "address"],
  Event: ["name", "startDate", "location"],
  Person: ["name"],
  Recipe: ["name", "image"],
  SoftwareApplication: ["name"],
  WebApplication: ["name"],
  Review: ["itemReviewed", "author"],
  VideoObject: ["name", "thumbnailUrl", "uploadDate"],
};

export function schemaItems(facts: PageFacts): { items: SchemaItem[]; findings: Finding[] } {
  const items: SchemaItem[] = [];
  const findings: Finding[] = [];
  facts.jsonLd.forEach((raw, index) => {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch (error) {
      items.push({ type: "(invalid JSON)", source: "json-ld", valid: false, problems: [error instanceof Error ? error.message : "JSON parse error"] });
      findings.push({ id: `jsonld-invalid-${index}`, title: "A JSON-LD block is not valid JSON", severity: "medium", evidence: raw.trim().slice(0, 200), impact: "Search engines skip structured data they cannot parse.", fix: "Fix the JSON syntax (a JSON validator shows where), or generate it from code.", refs: [REFS.seoStructured, REFS.schemaOrg] });
      return;
    }
    const nodes = (Array.isArray(value) ? value : [value]).flatMap((node) => {
      const graph = (node as { "@graph"?: unknown })?.["@graph"];
      return Array.isArray(graph) ? graph : [node];
    }) as Record<string, unknown>[];
    const context = JSON.stringify((Array.isArray(value) ? value[0] : value as Record<string, unknown>)?.["@context"] ?? "");
    for (const node of nodes) {
      const types = ([] as unknown[]).concat(node?.["@type"] ?? []).map(String);
      const type = types[0] ?? "(no @type)";
      const problems: string[] = [];
      if (!/schema\.org/.test(context) && !/schema\.org/.test(JSON.stringify(node?.["@context"] ?? ""))) problems.push("@context is not https://schema.org");
      if (!types.length) problems.push("no @type");
      for (const property of REQUIRED[type] ?? []) if (node[property] === undefined || node[property] === "") problems.push(`missing ${property}`);
      items.push({ type, source: "json-ld", valid: problems.length === 0, problems });
      if (problems.length) findings.push({ id: `jsonld-${type}-${index}`, title: `Structured data for ${type} is incomplete`, severity: "low", evidence: problems.join("; "), impact: "Incomplete structured data may not qualify for rich results.", fix: `Add ${problems.filter((problem) => problem.startsWith("missing")).map((problem) => problem.slice(8)).join(", ") || "the missing fields"}; see the type's page on schema.org.`, refs: [REFS.seoStructured, REFS.schemaOrg] });
    }
  });
  for (const type of new Set(facts.microdata)) items.push({ type: type.replace(/^https?:\/\/schema\.org\//, ""), source: "microdata", valid: /schema\.org\//.test(type), problems: /schema\.org\//.test(type) ? [] : ["itemtype is not a schema.org type"] });
  if (!items.length) findings.push({ id: "schema-missing", title: "No structured data", severity: "info", evidence: "No JSON-LD or microdata on the page.", impact: "Structured data helps search engines understand the page and can enable rich results.", fix: "Add JSON-LD describing the page (the Fix Kit has a starting point filled from this page).", refs: [REFS.seoStructured, REFS.schemaOrg] });
  return { items, findings };
}

/* ---------- AI readiness ---------- */

export function aiAccess(robotsBody: string | null, path: string): AiBotAccess[] {
  const robots = parseRobots(robotsBody ?? "");
  return AI_BOTS.map((bot) => ({ ...bot, allowed: robotsAllows(robots, path, bot.token.toLowerCase()) }));
}

/** The llms.txt format (llmstxt.org): an H1 title, an optional > summary, ## sections of - [name](url) links. */
export function validateLlmsTxt(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const first = lines.find((line) => line.trim())?.trim() ?? "";
  const problems: string[] = [];
  if (!/^# \S/.test(first)) problems.push("it does not start with a # title");
  if (/<html|<!doctype/i.test(text)) problems.push("it is an HTML page, not Markdown");
  const links = lines.filter((line) => /^\s*-\s*\[[^\]]+\]\([^)]+\)/.test(line));
  if (!links.length) problems.push("it has no - [name](url) links");
  return problems;
}

export function aiFindings(bots: AiBotAccess[], llms: Fetched): { findings: Finding[]; passed: string[] } {
  const findings: Finding[] = [];
  const passed: string[] = [];
  const blockedSearch = bots.filter((bot) => bot.purpose !== "training" && !bot.allowed);
  if (blockedSearch.length) {
    findings.push({ id: "ai-search-blocked", title: "robots.txt keeps AI search and assistants out", severity: "info", evidence: `Blocked: ${blockedSearch.map((bot) => bot.token).join(", ")}`, impact: "These services cannot read the page to answer or cite it. Blocking AI training is a choice; blocking search and user-requested fetches also hides you from AI answers.", fix: "If you want to appear in AI answers, allow the search and user agents (you can still block training bots).", refs: [REFS.seoRobots] });
  } else passed.push("AI search and assistant bots may read the page.");
  if (llms.status !== 200) findings.push({ id: "llms-missing", title: "No llms.txt", severity: "low", evidence: llms.status === null ? "/llms.txt did not answer." : `/llms.txt answered HTTP ${llms.status}.`, impact: "An llms.txt gives AI tools a short, clean map of your site. It is a proposal, not a standard; search engines do not need it.", fix: "Publish /llms.txt (the Fix Kit has one built from this page's title, description and links).", refs: [REFS.llmsTxt] });
  else {
    const problems = validateLlmsTxt(llms.body);
    if (problems.length) findings.push({ id: "llms-invalid", title: "llms.txt does not follow the format", severity: "low", evidence: problems.join("; "), impact: "Tools expecting the llms.txt format may not read it.", fix: "Start with # Site name, add a > one-line summary, then ## sections with - [Page](url): note links.", refs: [REFS.llmsTxt] });
    else passed.push("llms.txt is published in the expected format.");
  }
  return { findings, passed };
}

/* ---------- Fix Kit ---------- */

const xmlEscape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const htmlEscape = xmlEscape;

/** Same-site pages linked from this page (for sitemap.xml and llms.txt). */
export function siteLinks(facts: PageFacts, finalUrl: string, limit: number): { url: string; text: string }[] {
  const origin = new URL(finalUrl).origin;
  const seen = new Set<string>();
  const result: { url: string; text: string }[] = [];
  for (const link of [{ href: finalUrl, text: facts.titles[0] ?? "" }, ...facts.links]) {
    const url = absolute(link.href, finalUrl);
    if (!url) continue;
    const parsed = new URL(url);
    parsed.hash = "";
    if (parsed.origin !== origin || /\.(png|jpe?g|gif|svg|webp|pdf|zip|css|js|xml|txt)$/i.test(parsed.pathname)) continue;
    const clean = parsed.toString();
    if (seen.has(clean)) continue;
    seen.add(clean);
    result.push({ url: clean, text: link.text });
    if (result.length >= limit) break;
  }
  return result;
}

/** Ready-to-use files for what was found, filled from the page's own data (nothing made up). */
export function fixKit(input: Inputs, findings: Finding[]): FixFile[] {
  const { facts, finalUrl } = input;
  const page = new URL(finalUrl);
  const ids = new Set(findings.map((finding) => finding.id));
  const title = facts.titles[0] || facts.og["og:title"] || "";
  const description = facts.metaDescription || facts.og["og:description"] || "";
  const files: FixFile[] = [];

  if (ids.has("robots-missing") || ids.has("robots-no-sitemap")) {
    const current = input.robots.status === 200 ? input.robots.body.trimEnd() : "User-agent: *\nAllow: /";
    const aiBlock = AI_BOTS.map((bot) => `# User-agent: ${bot.token}\n# Disallow: /`).join("\n");
    files.push({
      name: "robots.txt",
      mime: "text/plain",
      content: `${current}\n\nSitemap: ${page.origin}/sitemap.xml\n\n# To keep a particular AI bot out, uncomment its two lines below.\n${aiBlock}\n`,
      why: ids.has("robots-missing") ? "The site has no robots.txt." : "robots.txt does not point to a sitemap (your existing rules are kept).",
    });
  }
  if (ids.has("sitemap-missing") || ids.has("sitemap-invalid")) {
    const urls = siteLinks(facts, finalUrl, 50);
    files.push({
      name: "sitemap.xml",
      mime: "application/xml",
      content: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((item) => `  <url>\n    <loc>${xmlEscape(item.url)}</loc>\n  </url>`).join("\n")}\n</urlset>\n`,
      why: `Lists this page and the ${urls.length - 1} same-site page${urls.length === 2 ? "" : "s"} it links to. Add any others.`,
    });
  }
  if (ids.has("llms-missing") || ids.has("llms-invalid")) {
    const links = siteLinks(facts, finalUrl, 20);
    const name = facts.og["og:site_name"] || title.split(/[|–—-]/).pop()?.trim() || page.hostname;
    files.push({
      name: "llms.txt",
      mime: "text/markdown",
      content: `# ${name}\n\n${description ? `> ${description}\n\n` : ""}## Pages\n\n${links.map((item) => `- [${(item.text || item.url).replace(/[[\]]/g, "")}](${item.url})`).join("\n")}\n`,
      why: "Built from this page's title, description and the same-site links on it. Add a short note after each link if you like.",
    });
  }
  if (["title-missing", "description-missing", "canonical-missing", "canonical-other-host", "og-missing", "og-image-relative", "viewport-missing"].some((id) => ids.has(id))) {
    const lines = [
      title ? `<title>${htmlEscape(title)}</title>` : "<!-- Write a title of about 30–60 characters: --> <title></title>",
      description ? `<meta name="description" content="${htmlEscape(description)}">` : '<!-- Write a description of about 120–160 characters: --> <meta name="description" content="">',
      `<link rel="canonical" href="${htmlEscape(finalUrl)}">`,
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      title ? `<meta property="og:title" content="${htmlEscape(title)}">` : "",
      description ? `<meta property="og:description" content="${htmlEscape(description)}">` : "",
      `<meta property="og:url" content="${htmlEscape(finalUrl)}">`,
      facts.og["og:image"] ? `<meta property="og:image" content="${htmlEscape(absolute(facts.og["og:image"], finalUrl) ?? facts.og["og:image"])}">` : "<!-- Add an absolute 1200×630 image URL: --> <meta property=\"og:image\" content=\"\">",
    ].filter(Boolean);
    files.push({ name: "meta-tags.html", mime: "text/html", content: `${lines.join("\n")}\n`, why: "Tags for the page's <head>, filled from what the page already has; empty ones are marked for you to write." });
  }
  if (ids.has("schema-missing")) {
    const node: Record<string, unknown> = { "@type": "WebSite", name: facts.og["og:site_name"] || title || page.hostname, url: page.origin + "/" };
    if (description) node.description = description;
    const graph: Record<string, unknown>[] = [node, { "@type": "WebPage", name: title || page.hostname, url: finalUrl, ...(description ? { description } : {}) }];
    files.push({
      name: "structured-data.json",
      mime: "application/ld+json",
      content: `${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }, null, 2)}\n`,
      why: 'A starting point from this page\'s name, address and description. Put it in <script type="application/ld+json"> and add more about your business.',
    });
  }
  return files;
}
