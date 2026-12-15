/**
 * A small Worker of its own (wrangler.redirects.jsonc) for the extra hostnames of the domain.
 *
 * - docs.<domain>/<page> goes to <site>/docs/<page>: an easy address for the Docs, which stay one
 *   set of pages on the main site (same header, same app links, one address per page for search engines).
 * - www.<domain>/<path> goes to <site>/<path>.
 *
 * It is separate from the main Worker because the main one serves its static files before any
 * code runs, so it cannot tell hostnames apart.
 */

export function redirectTarget(requestUrl: URL, site: string): string {
  const target = new URL(site);
  let path = requestUrl.pathname.replace(/\/+$/, "");
  if (requestUrl.hostname.startsWith("docs.")) {
    // docs.<domain>/docs/x would otherwise become /docs/docs/x.
    if (path === "/docs" || path.startsWith("/docs/")) path = path.slice("/docs".length);
    path = `/docs${path}`;
  }
  target.pathname = path || "/";
  target.search = requestUrl.search;
  return target.toString();
}

export default {
  fetch(request: Request, env: { SITE_ORIGIN: string }): Response {
    return new Response(null, {
      status: 301,
      headers: {
        Location: redirectTarget(new URL(request.url), env.SITE_ORIGIN),
        // A day, so the alias can still be changed later without visitors stuck on an old answer.
        "Cache-Control": "public, max-age=86400",
        "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
        "Referrer-Policy": "no-referrer",
      },
    });
  },
};
