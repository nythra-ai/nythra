import { checkResources } from "@nythra/shared";
import type { TaskPermissions } from "@nythra/shared";
import { withDeadline } from "../lib/deadline";
import { publicUrl } from "../tasks/plan";
import { shieldText } from "../shield/sanitize";
import type { ShieldFinding } from "../shield/sanitize";
import { USER_AGENT, parseRobots, robotsAllows } from "./robots";

/**
 * Reads one web page for research, politely and safely:
 * the person's site permissions (every hop), robots.txt, one request per second per host,
 * 10-second timeouts, at most 512 KB, HTML or plain text only, at most 3 redirects.
 * The text goes through the shield before anything else sees it.
 */

export type FetchOptions = {
  db: D1Database;
  permissions: TaskPermissions;
  /** Development only: hosts (host:port) that may be fetched although they are not public, for tests. */
  testHosts: string[];
  /** Only text inside elements matching this CSS selector (Watchers: one part of a page). */
  selector?: string;
  /** Fewest characters of readable text for the page to count (research wants real articles; a watched page may be short). */
  minChars?: number;
  now?: () => number;
};

export type PageRead =
  | {
      ok: true;
      url: string;
      finalUrl: string;
      title: string;
      publishedAt: string | null;
      text: string;
      findings: ShieldFinding[];
    }
  | { ok: false; url: string; reason: string; fetched: boolean };

const MAX_BYTES = 512 * 1024;
const MAX_TEXT = 20_000;
const MAX_REDIRECTS = 3;
const ROBOTS_TTL_MS = 24 * 60 * 60 * 1000;
/** A robots.txt that could not be fetched is retried after 10 minutes, not a day. */
const ROBOTS_FAILURE_TTL_MS = 10 * 60 * 1000;
const HOST_GAP_MS = 1000;

/** The address, if Nythra may open it at all (public, or a development test host). */
export function openableUrl(raw: string, testHosts: string[]): { url: string; host: string; origin: string } | null {
  const pub = publicUrl(raw);
  if (pub) return { ...pub, origin: new URL(pub.url).origin };
  try {
    const parsed = new URL(raw);
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") && testHosts.includes(parsed.host)) {
      parsed.hash = "";
      return { url: parsed.toString(), host: parsed.hostname, origin: parsed.origin };
    }
  } catch {
    return null;
  }
  return null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));



/** Waits until this host was last asked at least a second ago, then claims the slot. */
export async function politeSlot(db: D1Database, host: string, now: () => number) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const at = now();
    const claimed = await db
      .prepare(
        `INSERT INTO fetch_hosts (host, last_at) VALUES (?1, ?2)
         ON CONFLICT(host) DO UPDATE SET last_at = ?2 WHERE last_at <= ?3
         RETURNING last_at`,
      )
      .bind(host, at, at - HOST_GAP_MS)
      .first<{ last_at: number }>();
    if (claimed) return;
    const row = await db.prepare("SELECT last_at FROM fetch_hosts WHERE host = ?1").bind(host).first<{ last_at: number }>();
    await sleep(Math.max(50, (row?.last_at ?? at) + HOST_GAP_MS - at));
  }
  throw new Error("busy host");
}

/** robots.txt for an origin, from the day cache or the site. Unreachable or 5xx: treated as "disallow all". */
export async function robotsFor(options: Pick<FetchOptions, "db" | "now">, origin: string, host: string): Promise<string> {
  const { db } = options;
  const now = (options.now ?? Date.now)();
  const cached = await db.prepare("SELECT body, fetched_at FROM robots_cache WHERE host = ?1").bind(origin).first<{ body: string; fetched_at: number }>();
  if (cached && now - cached.fetched_at < ROBOTS_TTL_MS) return cached.body;
  let body: string;
  let failed = false;
  try {
    await politeSlot(db, host, options.now ?? Date.now);
    body = await withDeadline(async (signal) => {
      const response = await fetch(`${origin}/robots.txt`, { redirect: "follow", signal, headers: { "User-Agent": USER_AGENT } });
      if (response.ok) return (await response.text()).slice(0, 200_000);
      await response.body?.cancel();
      // No robots.txt (4xx): everything is allowed. Server trouble (5xx): nothing is, for now.
      if (response.status >= 500) failed = true;
      return response.status >= 500 ? "User-agent: *\nDisallow: /" : "";
    }, 6000);
  } catch {
    // Unreachable: read nothing from this site for now (fail closed), and ask again soon.
    body = "User-agent: *\nDisallow: /";
    failed = true;
  }
  await db
    .prepare(
      "INSERT INTO robots_cache (host, body, fetched_at) VALUES (?1, ?2, ?3) ON CONFLICT(host) DO UPDATE SET body = ?2, fetched_at = ?3",
    )
    // A failure is stored as if fetched long ago, so it expires after ROBOTS_FAILURE_TTL_MS.
    .bind(origin, body, failed ? now - ROBOTS_TTL_MS + ROBOTS_FAILURE_TTL_MS : now)
    .run();
  return body;
}

const SKIP = new Set(["aside", "script", "style", "noscript", "template", "svg", "iframe", "object", "embed", "canvas", "head", "nav", "footer", "form", "button", "select"]);
/** Page furniture: menus, language lists, cookie banners, tables of contents. */
const FURNITURE_ROLE = /^(navigation|banner|contentinfo|complementary|search|menu|menubar|dialog)$/i;
/** A class or id that names furniture: the whole word, or the word followed by "-…" / "_…" ("menu", "cookie-banner"). */
const FURNITURE_NAME = /^(nav|navbar|navbox|navigation|menu|sidebar|breadcrumbs?|cookie|consent|banner|interlanguage|toc|share|social|related|newsletter|subscribe|advert|ads?)([-_].*)?$/i;
const NEVER_FURNITURE = new Set(["html", "body", "main", "article"]);
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const BLOCK = new Set(["p", "div", "li", "tr", "br", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "blockquote", "pre", "dd", "dt", "td", "th", "header", "main", "figcaption", "table", "ul", "ol"]);
const HIDDEN_STYLE = /(display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d])|opacity\s*:\s*0(?![.\d])|height\s*:\s*0(?![.\d])[^;]*;[^"]*overflow\s*:\s*hidden|clip\s*:\s*rect\(0|left\s*:\s*-\d{3,}px|text-indent\s*:\s*-\d{3,}px)/i;
// Not plain "hidden": utility CSS uses it for "hidden on small screens", which is visible content.
const HIDDEN_CLASS = /(^|\s)(sr-only|visually-hidden|screen-reader-text)(\s|$)/i;

/** Extracts readable text, hidden text, title and publication date from HTML (HTMLRewriter, streaming). */
/** A CSS selector Nythra accepts: simple characters only, short. */
export function safeSelector(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const selector = value.trim();
  return selector && selector.length <= 120 && /^[a-zA-Z0-9\s#.\-_:>*[\]="'()^$~|,]+$/.test(selector) ? selector : null;
}

async function extract(response: Response, selector?: string): Promise<{ text: string; hidden: string[]; title: string; publishedAt: string | null }> {
  const stack: { skip: boolean; hidden: boolean; main: boolean; selected: boolean }[] = [];
  // Set by the selector handler (registered first) for the element the "*" handler sees next.
  let matchedSelector = false;
  let selectedText = "";
  let visible = "";
  let mainText = "";
  let hiddenText = "";
  const hidden: string[] = [];
  let title = "";
  let inTitle = false;
  let publishedAt: string | null = null;
  const top = () => stack[stack.length - 1] ?? { skip: false, hidden: false, main: false, selected: false };

  // One end-tag handler per element is all HTMLRewriter keeps, so <title> is handled in the "*" handler too.
  let rewriter = new HTMLRewriter();
  if (selector) {
    rewriter = rewriter.on(selector, {
      element() {
        matchedSelector = true;
      },
    });
  }
  rewriter = rewriter
    .on('meta[property="article:published_time"], meta[name="date"], meta[name="pubdate"], meta[itemprop="datePublished"], meta[name="dc.date"]', {
      element(element) {
        publishedAt ??= element.getAttribute("content");
      },
    })
    .on("*", {
      element(element) {
        const tag = element.tagName.toLowerCase();
        const parent = top();
        const isHidden =
          element.hasAttribute("hidden") ||
          element.getAttribute("aria-hidden") === "true" ||
          HIDDEN_STYLE.test(element.getAttribute("style") ?? "") ||
          HIDDEN_CLASS.test(element.getAttribute("class") ?? "");
        if (BLOCK.has(tag)) {
          if (parent.hidden) hiddenText += "\n";
          else if (!parent.skip) {
            visible += "\n";
            if (parent.main) mainText += "\n";
          }
        }
        const selectedHere = matchedSelector;
        matchedSelector = false;
        if (VOID.has(tag)) return;
        const isTitle = tag === "title" && !title;
        if (isTitle) inTitle = true;
        const names = `${element.getAttribute("class") ?? ""} ${element.getAttribute("id") ?? ""}`.split(/\s+/).filter(Boolean);
        const furniture =
          !NEVER_FURNITURE.has(tag) &&
          (FURNITURE_ROLE.test(element.getAttribute("role") ?? "") || names.some((name) => FURNITURE_NAME.test(name)));
        const frame = {
          skip: parent.skip || SKIP.has(tag) || furniture,
          hidden: !parent.skip && (parent.hidden || isHidden),
          main: parent.main || tag === "main" || tag === "article",
          selected: parent.selected || selectedHere,
        };
        stack.push(frame);
        try {
          element.onEndTag(() => {
            if (isTitle) inTitle = false;
            // Elements left open inside this one (an unclosed <li>, say) close with it.
            const at = stack.lastIndexOf(frame);
            if (at >= 0) stack.length = at;
            if (frame.hidden && !parent.hidden && hiddenText.trim()) {
              hidden.push(hiddenText.trim());
              hiddenText = "";
            }
          });
        } catch {
          stack.splice(stack.lastIndexOf(frame), 1);
        }
      },
    })
    .onDocument({
      text(chunk) {
        if (inTitle) {
          title += chunk.text;
          return;
        }
        const frame = top();
        if (frame.skip) return;
        if (frame.hidden) {
          hiddenText += chunk.text;
          return;
        }
        visible += chunk.text;
        if (frame.main) mainText += chunk.text;
        if (frame.selected) selectedText += chunk.text;
      },
    });

  await rewriter.transform(response).arrayBuffer();
  if (hiddenText.trim()) hidden.push(hiddenText.trim());
  const decode = (text: string) =>
    text
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
      .replace(/[ \t\f\r]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  const main = decode(mainText);
  return {
    text: selector ? decode(selectedText) : main.length >= 500 ? main : decode(visible),
    hidden: hidden.map(decode).filter(Boolean),
    title: decode(title).slice(0, 300),
    publishedAt,
  };
}

/** Reads a size-capped body as text. */
async function cappedText(response: Response): Promise<string> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  while (bytes < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel().catch(() => undefined);
  return text;
}

export async function readPage(raw: string, options: FetchOptions): Promise<PageRead> {
  const now = options.now ?? Date.now;
  let url = raw;
  let fetched = false;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const target = openableUrl(url, options.testHosts);
    if (!target) return { ok: false, url: raw, reason: "Not a public web address.", fetched };
    const verdict = checkResources([{ kind: "site", url: target.url, host: target.host }], options.permissions);
    if (!verdict.ok) {
      return { ok: false, url: raw, reason: hop === 0 ? verdict.reason : `${verdict.reason} (a redirect led there)`, fetched };
    }
    const robots = parseRobots(await robotsFor(options, target.origin, target.host));
    const parsed = new URL(target.url);
    if (!robotsAllows(robots, `${parsed.pathname}${parsed.search}`)) {
      return { ok: false, url: raw, reason: `The site's robots.txt asks bots not to read this page.`, fetched };
    }

    await politeSlot(options.db, target.host, now);
    fetched = true;
    // Headers and body together within 12 seconds.
    let fetchedPage: { response: Response; body: string | null };
    try {
      fetchedPage = await withDeadline(async (signal) => {
        const response = await fetch(target.url, {
          redirect: "manual",
          signal,
          headers: { "User-Agent": USER_AGENT, Accept: "text/html,text/plain;q=0.8" },
        });
        const type = (response.headers.get("Content-Type") ?? "").toLowerCase();
        const length = Number(response.headers.get("Content-Length") ?? 0);
        const readable = response.ok && (type.includes("html") || type.includes("text/plain")) && length <= MAX_BYTES * 4;
        if (!readable) {
          await response.body?.cancel();
          return { response, body: null };
        }
        return { response, body: await cappedText(response) };
      }, 12_000);
    } catch {
      return { ok: false, url: raw, reason: "The page did not answer in time.", fetched };
    }
    const { response } = fetchedPage;
    const location = response.headers.get("Location");
    if (response.status >= 300 && response.status < 400 && location) {
      url = new URL(location, target.url).toString();
      continue;
    }
    if (!response.ok) return { ok: false, url: raw, reason: `The page answered with HTTP ${response.status}.`, fetched };
    const type = (response.headers.get("Content-Type") ?? "").toLowerCase();
    if (fetchedPage.body === null) {
      const length = Number(response.headers.get("Content-Length") ?? 0);
      if (length > MAX_BYTES * 4) return { ok: false, url: raw, reason: "The page is too large to read.", fetched };
      return { ok: false, url: raw, reason: `Nythra cannot read this kind of file yet (${type.split(";")[0] || "unknown type"}).`, fetched };
    }
    let page: { text: string; hidden: string[]; title: string; publishedAt: string | null };
    try {
      page = type.includes("text/plain")
        ? { text: fetchedPage.body, hidden: [], title: target.url, publishedAt: null }
        : await withDeadline(() => extract(new Response(fetchedPage.body, { headers: { "Content-Type": "text/html" } }), options.selector), 5000);
    } catch {
      return { ok: false, url: raw, reason: "The page could not be read.", fetched };
    }
    const shielded = shieldText(page.text, page.hidden);
    if (options.selector && !shielded.text.trim()) {
      return { ok: false, url: raw, reason: `Nothing on the page matches “${options.selector}”.`, fetched };
    }
    if (!options.selector && shielded.text.length < (options.minChars ?? 200)) {
      return { ok: false, url: raw, reason: "The page has too little readable text (it may need JavaScript).", fetched };
    }
    return {
      ok: true,
      url: raw,
      finalUrl: target.url,
      title: page.title || target.host,
      publishedAt: page.publishedAt,
      text: shielded.text.slice(0, MAX_TEXT),
      findings: shielded.findings,
    };
  }
  return { ok: false, url: raw, reason: "Too many redirects.", fetched };
}
