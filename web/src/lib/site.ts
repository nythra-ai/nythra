/**
 * Public address of the site. The domain is not decided yet, so it comes from
 * SITE_URL; set it before deploying or metadata, sitemap and robots will point
 * at localhost.
 */
export const SITE_URL = (process.env.SITE_URL ?? "http://localhost:3210").replace(/\/$/, "");

export const SITE_NAME = "Nythra";
export const SITE_DESCRIPTION =
  "Nythra is an AI agent in the making. It will research with sources, read your files, watch the web and check what you build. You approve the plan; it will follow through.";
