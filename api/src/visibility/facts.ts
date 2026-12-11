/**
 * What a crawler sees in a page's first HTML (no JavaScript run): title, meta tags, headings,
 * images, links, Open Graph, structured data and signs of client-side rendering. Runs in the
 * Worker with HTMLRewriter (streaming, little CPU). HTMLRewriter keeps one onEndTag per element,
 * so each element type below registers at most one.
 */

export type PageFacts = {
  lang: string | null;
  titles: string[];
  metaDescription: string | null;
  canonicals: string[];
  metaRobots: string | null;
  viewport: boolean;
  headings: { level: number; text: string }[];
  images: { src: string; alt: string | null }[];
  links: { href: string; text: string }[];
  hreflang: { lang: string; href: string }[];
  og: Record<string, string>;
  twitter: Record<string, string>;
  jsonLd: string[];
  microdata: string[];
  /** Characters of readable text in the raw HTML (scripts and styles excluded). */
  textChars: number;
  scripts: number;
  externalScripts: number;
  /** A typical app mount point (#root, #app, #__next…) is present. */
  appRoot: string | null;
  noscriptText: string;
};

export async function pageFacts(html: string): Promise<PageFacts> {
  const facts: PageFacts = {
    lang: null,
    titles: [],
    metaDescription: null,
    canonicals: [],
    metaRobots: null,
    viewport: false,
    headings: [],
    images: [],
    links: [],
    hreflang: [],
    og: {},
    twitter: {},
    jsonLd: [],
    microdata: [],
    textChars: 0,
    scripts: 0,
    externalScripts: 0,
    appRoot: null,
    noscriptText: "",
  };
  let skip = 0;
  let inTitle = false;
  let inHeading = false;
  let inJsonLd = false;
  let inNoscript = false;
  let link: { href: string; text: string } | null = null;

  const rewriter = new HTMLRewriter()
    .on("html", {
      element(element) {
        facts.lang = element.getAttribute("lang");
      },
    })
    .on("title", {
      element() {
        facts.titles.push("");
        inTitle = true;
      },
      text(chunk) {
        facts.titles[facts.titles.length - 1] += chunk.text;
        if (chunk.lastInTextNode) inTitle = false;
      },
    })
    .on("meta", {
      element(element) {
        const name = (element.getAttribute("name") ?? "").toLowerCase();
        const property = (element.getAttribute("property") ?? "").toLowerCase();
        const content = element.getAttribute("content") ?? "";
        if (name === "description") facts.metaDescription ??= content;
        if (name === "robots" || name === "googlebot") facts.metaRobots = [facts.metaRobots, content].filter(Boolean).join(", ");
        if (name === "viewport") facts.viewport = true;
        if (property.startsWith("og:")) facts.og[property] ??= content;
        if (name.startsWith("twitter:")) facts.twitter[name] ??= content;
      },
    })
    .on("link", {
      element(element) {
        const rel = (element.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
        const href = element.getAttribute("href") ?? "";
        if (rel.includes("canonical")) facts.canonicals.push(href);
        if (rel.includes("alternate") && element.getAttribute("hreflang")) facts.hreflang.push({ lang: element.getAttribute("hreflang")!, href });
      },
    })
    .on("h1, h2, h3, h4, h5, h6", {
      element(element) {
        facts.headings.push({ level: Number(element.tagName.slice(1)), text: "" });
        inHeading = true;
        element.onEndTag(() => {
          inHeading = false;
        });
      },
    })
    .on("img", {
      element(element) {
        facts.images.push({ src: element.getAttribute("src") ?? element.getAttribute("data-src") ?? "", alt: element.getAttribute("alt") });
      },
    })
    .on("a[href]", {
      element(element) {
        const current = { href: element.getAttribute("href") ?? "", text: "" };
        link = current;
        facts.links.push(current);
        element.onEndTag(() => {
          link = null;
        });
      },
    })
    .on("[itemtype]", {
      element(element) {
        facts.microdata.push(element.getAttribute("itemtype") ?? "");
      },
    })
    .on("#root, #app, #__next, #___gatsby, #svelte, [data-reactroot]", {
      element(element) {
        facts.appRoot ??= element.getAttribute("id") ?? "data-reactroot";
      },
    })
    .on('script[type="application/ld+json"]', {
      element() {
        facts.jsonLd.push("");
        inJsonLd = true;
      },
      text(chunk) {
        facts.jsonLd[facts.jsonLd.length - 1] += chunk.text;
        if (chunk.lastInTextNode) inJsonLd = false;
      },
    })
    .on("script", {
      element(element) {
        facts.scripts++;
        if (element.getAttribute("src")) facts.externalScripts++;
      },
    })
    .on("script, style, template, svg", {
      element(element) {
        skip++;
        element.onEndTag(() => {
          skip--;
        });
      },
    })
    .on("noscript", {
      element(element) {
        inNoscript = true;
        element.onEndTag(() => {
          inNoscript = false;
        });
      },
    })
    .onDocument({
      text(chunk) {
        const text = chunk.text;
        if (inTitle || inJsonLd) return;
        if (inNoscript) {
          facts.noscriptText += text;
          return;
        }
        if (skip > 0) return;
        const clean = text.replace(/\s+/g, " ");
        facts.textChars += clean.trim().length;
        if (inHeading) {
          const heading = facts.headings[facts.headings.length - 1]!;
          heading.text = `${heading.text}${clean}`.slice(0, 300);
        }
        const current = link as { href: string; text: string } | null;
        if (current && current.text.length < 120) current.text = `${current.text}${clean}`.slice(0, 120);
      },
    });

  await rewriter.transform(new Response(html, { headers: { "Content-Type": "text/html" } })).arrayBuffer();
  facts.titles = facts.titles.map((title) => title.replace(/\s+/g, " ").trim());
  facts.headings = facts.headings.map((heading) => ({ ...heading, text: heading.text.replace(/\s+/g, " ").trim() }));
  facts.links = facts.links.map((item) => ({ href: item.href, text: item.text.replace(/\s+/g, " ").trim() }));
  facts.noscriptText = facts.noscriptText.replace(/\s+/g, " ").trim().slice(0, 300);
  return facts;
}
