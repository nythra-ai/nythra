import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/** Open to every crawler, AI crawlers included: the page is public by design. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/" }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}

// Generated once at build time (the site is a static export).
export const dynamic = "force-static";
