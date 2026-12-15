import type { Metadata } from "next";
import ogImage from "@/app/opengraph-image.png";
import { SITE_NAME, X_HANDLE } from "./site";

/** The share image every page uses (the same file as the home page's opengraph-image.png). */
export const OG_IMAGE = {
  url: ogImage.src,
  width: ogImage.width,
  height: ogImage.height,
  alt: 'Nythra: eight workspaces, one agent, real work. The headline "Eight workspaces. One agent. Real work." and a short description on the left, a clear glass drop on the right.',
};

/**
 * Open Graph and X card tags for one page. A page that sets openGraph or twitter replaces the
 * layout's whole object (Next does not merge them), so without this a shared link shows the home
 * page's title and address, or no image at all.
 */
export function shareMeta(title: string, description: string, url: string): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    openGraph: { type: "website", siteName: SITE_NAME, locale: "en_US", title, description, url, images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", site: X_HANDLE, creator: X_HANDLE, title, description, images: [OG_IMAGE] },
  };
}

/** A page title that stays within about 60 characters, the length search results show in full. */
export function fitTitle(...candidates: string[]): string {
  return candidates.find((title) => title.length <= 60) ?? candidates[candidates.length - 1]!;
}
