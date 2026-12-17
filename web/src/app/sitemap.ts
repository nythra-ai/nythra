import type { MetadataRoute } from "next";
import { WORKSPACES } from "@/components/scene/stage";
import { DOCS } from "@/content/docs";
import { tokenContract } from "@nythra/shared";
import { docsUrl, SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_URL}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/features`, changeFrequency: "monthly", priority: 0.8 },
    ...WORKSPACES.map((ws) => ({ url: `${SITE_URL}/features/${ws.slug}`, changeFrequency: "monthly" as const, priority: 0.8 })),
    ...DOCS.map((doc) => ({ url: docsUrl(doc.slug), changeFrequency: "monthly" as const, priority: 0.6 })),
    { url: `${SITE_URL}/limitations`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/privacy`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/terms`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/status`, changeFrequency: "daily", priority: 0.3 },
    { url: `${SITE_URL}/bot`, changeFrequency: "yearly", priority: 0.2 },
    // The token page is listed once there is a token (before that it only says "coming soon").
    ...(tokenContract() ? [{ url: `${SITE_URL}/token`, changeFrequency: "monthly" as const, priority: 0.4 }] : []),
  ];
}

// Generated once at build time (the site is a static export).
export const dynamic = "force-static";
