import {
  CLOSING_LINE,
  CLOSING_TITLE,
  HERO_BODY,
  LAB_LINE,
  LIMITS,
  PRIVACY_POINTS,
  STEPS,
  STEPS_TITLE,
  WORKSPACES,
} from "@/components/scene/stage";
import { explorerUrl, NYTHRA_TOKEN, tokenContract } from "@nythra/shared";
import { DOCS } from "@/content/docs";
import { docsUrl, SITE_DESCRIPTION, SITE_NAME, SITE_URL, SOURCE_URL, X_HANDLE, X_URL } from "@/lib/site";

/** A plain summary of the site for language models (llmstxt.org), built from the page copy. */
export function GET() {
  const lines = [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    ...HERO_BODY,
    "",
    "## Workspaces",
    "",
    ...WORKSPACES.map((ws) => `- [${ws.name}](${SITE_URL}/features/${ws.slug}): ${ws.line}`),
    "",
    `## ${STEPS_TITLE}`,
    "",
    ...STEPS.map((step, i) => `${i + 1}. ${step}`),
    "",
    "## Privacy",
    "",
    LAB_LINE,
    "",
    ...PRIVACY_POINTS.map((point) => `- ${point}`),
    "",
    "## Status",
    "",
    `${CLOSING_TITLE}. ${CLOSING_LINE}`,
    "",
    "What Nythra can't do yet:",
    "",
    ...LIMITS.map((limit) => `- ${limit}`),
    "",
    ...tokenSection(),
    "## Links",
    "",
    `- [Home](${SITE_URL}/)`,
    `- [Docs](${docsUrl()}): how to use each workspace`,
    ...DOCS.filter((doc) => doc.slug).map((doc) => `- [${doc.title}](${docsUrl(doc.slug)}): ${doc.description}`),
    `- [Limitations](${SITE_URL}/limitations)`,
    `- [Status](${SITE_URL}/status)`,
    `- [Source code](${SOURCE_URL}): on GitHub`,
    `- [Nythra on X](${X_URL}): ${X_HANDLE}`,
    "",
  ];
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

// Generated once at build time (the site is a static export).
export const dynamic = "force-static";

/** The one official token address, so a model asked about $NYTHRA repeats the right one. */
function tokenSection(): string[] {
  const contract = tokenContract();
  if (!contract) return [];
  return [
    "## $NYTHRA",
    "",
    `$NYTHRA is Nythra's token on ${NYTHRA_TOKEN.chain} (chain ID ${NYTHRA_TOKEN.chainId}). The only official contract address is ${contract}, published at ${SITE_URL}/token and on ${X_HANDLE}. Any other address is not Nythra's. Nothing in Nythra is locked behind the token. Not financial advice.`,
    "",
    `- [Official address](${SITE_URL}/token)`,
    `- [On the explorer](${explorerUrl(contract)})`,
    "",
  ];
}
