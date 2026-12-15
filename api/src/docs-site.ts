/**
 * The Worker for docs.<domain> and www.<domain> (wrangler.docs.jsonc).
 *
 * docs.<domain> serves the Docs at addresses of their own (docs.nythra.run/shield), from the same static
 * build as the main site: /shield is read from the build's /docs/shield, and the build's shared files
 * (/_next, fonts, icons) are served as they are. Anything that is not a Docs page belongs to the main
 * site and is sent there. The Docs are built with DOCS_URL set, so their links already point here
 * (and their links to the rest of the site point to the main domain).
 *
 * www.<domain> sends everything to the same path on the main site.
 */

type Env = { ASSETS: Fetcher; SITE_ORIGIN: string };

/** Files every page loads, kept at the same path on both hosts. */
const SHARED = /^\/(?:_next|brand|fonts)\/|^\/(?:favicon\.ico|icon\.svg|apple-icon\.png|opengraph-image\.png)$/;

export type DocsRoute =
  | { kind: "file"; path: string }
  | { kind: "page"; path: string }
  | { kind: "here"; path: string }
  | { kind: "robots" };

/** Where a request to the docs host is answered from. */
export function docsRoute(pathname: string): DocsRoute {
  // Old style addresses (docs.<domain>/docs/shield) go to the short one.
  if (pathname === "/docs" || pathname.startsWith("/docs/")) return { kind: "here", path: pathname.slice("/docs".length) || "/" };
  if (pathname === "/robots.txt") return { kind: "robots" };
  if (SHARED.test(pathname)) return { kind: "file", path: pathname };
  return { kind: "page", path: pathname === "/" ? "/docs" : `/docs${pathname}` };
}

/** The main site's address for /docs/<page> on the main domain (a Docs page now lives on the docs host). */
export function docsAddress(pathname: string, search: string, docsOrigin: string): string {
  const rest = pathname.slice("/docs".length).replace(/\/+$/, "");
  return `${docsOrigin.replace(/\/$/, "")}${rest || "/"}${search}`;
}

const ROBOTS = (site: string) => `User-Agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`;

function moved(location: string): Response {
  return new Response(null, {
    status: 301,
    headers: {
      Location: location,
      // A day, so these addresses can still change later without visitors stuck on an old answer.
      "Cache-Control": "public, max-age=86400",
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    },
  });
}

async function docsHost(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const site = env.SITE_ORIGIN.replace(/\/$/, "");
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  const route = docsRoute(url.pathname);
  if (route.kind === "here") return moved(`${route.path}${url.search}`);
  if (route.kind === "robots") {
    return new Response(ROBOTS(site), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600, no-transform" } });
  }
  const target = new URL(url);
  target.pathname = route.path;
  const response = await env.ASSETS.fetch(new Request(target, request));
  if (route.kind === "file") return response;
  // Not a Docs page: it is a page of the main site (/features, /app/chat…), or nothing at all.
  if (response.status === 404) return moved(`${site}${url.pathname}${url.search}`);
  // Redirects from the static files (a trailing slash, say) point into /docs; give them back the short address.
  const location = response.headers.get("Location");
  if (location && response.status >= 300 && response.status < 400) {
    const to = new URL(location, target);
    if (to.origin === url.origin && (to.pathname === "/docs" || to.pathname.startsWith("/docs/"))) {
      const headers = new Headers(response.headers);
      headers.set("Location", `${to.pathname.slice("/docs".length) || "/"}${to.search}`);
      return new Response(null, { status: response.status, headers });
    }
  }
  return response;
}

export default {
  fetch(request: Request, env: Env): Promise<Response> | Response {
    const url = new URL(request.url);
    if (url.hostname.startsWith("www.")) return moved(`${env.SITE_ORIGIN.replace(/\/$/, "")}${url.pathname}${url.search}`);
    return docsHost(request, env);
  },
};
