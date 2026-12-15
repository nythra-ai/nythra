/**
 * Public address of the site. The domain is not decided yet, so it comes from
 * SITE_URL; set it before deploying or metadata, sitemap and robots will point
 * at localhost.
 */
export const SITE_URL = (process.env.SITE_URL || "http://localhost:3210").replace(/\/$/, "");

/**
 * Where the Docs live. With DOCS_URL set (production: https://docs.nythra.run) they have a host of
 * their own, served from this same build by the docs Worker (api/src/docs-site.ts); links to them are
 * absolute, and links from them to the rest of the site go to SITE_URL. Without it (development, e2e)
 * they are this site's /docs pages.
 */
export const DOCS_URL = (process.env.DOCS_URL || "").replace(/\/$/, "");

/** A link to a Docs page ("" = the first page). */
export function docsHref(slug = ""): string {
  if (DOCS_URL) return `${DOCS_URL}/${slug}`;
  return slug ? `/docs/${slug}` : "/docs";
}

/** The full address of a Docs page, for canonical links, the sitemap and llms.txt. */
export function docsUrl(slug = ""): string {
  return DOCS_URL ? docsHref(slug) : `${SITE_URL}${docsHref(slug)}`;
}

/** A link from a Docs page to another page of the site (absolute when the Docs are on their own host). */
export function fromDocs(path: string): string {
  return DOCS_URL ? `${SITE_URL}${path}` : path;
}

export const SITE_NAME = "Nythra";
/** The public source code. */
export const SOURCE_URL = "https://github.com/nythra-ai/nythra";
/** The official account on X. */
export const X_HANDLE = "@nythra_run";
export const X_URL = "https://x.com/nythra_run";
export const SITE_DESCRIPTION =
  "Nythra is an AI agent that does the work: research with sources, your files read in your browser, watchers on the web and checks on what you build.";
