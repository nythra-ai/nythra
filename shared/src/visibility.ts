import type { ShieldReport } from "./shield";

/**
 * Visibility Check (phase 10): SEO basics, speed, structured data and AI readiness, with a Fix Kit.
 * No AI model is used anywhere in it. Shared by the API and the web app.
 */

/**
 * AI crawlers and agents, as named in robots.txt. Kept here so the list is easy to update.
 * "training" = collects data to train models; "search" = fetches pages to cite in AI answers;
 * "user" = fetches a page because a person asked.
 */
export const AI_BOTS: { token: string; owner: string; purpose: "training" | "search" | "user" }[] = [
  { token: "GPTBot", owner: "OpenAI", purpose: "training" },
  { token: "OAI-SearchBot", owner: "OpenAI", purpose: "search" },
  { token: "ChatGPT-User", owner: "OpenAI", purpose: "user" },
  { token: "ClaudeBot", owner: "Anthropic", purpose: "training" },
  { token: "Claude-SearchBot", owner: "Anthropic", purpose: "search" },
  { token: "Claude-User", owner: "Anthropic", purpose: "user" },
  { token: "PerplexityBot", owner: "Perplexity", purpose: "search" },
  { token: "Perplexity-User", owner: "Perplexity", purpose: "user" },
  { token: "Google-Extended", owner: "Google (Gemini training opt-out token)", purpose: "training" },
  { token: "Applebot-Extended", owner: "Apple (training opt-out token)", purpose: "training" },
  { token: "CCBot", owner: "Common Crawl", purpose: "training" },
  { token: "Bytespider", owner: "ByteDance", purpose: "training" },
  { token: "Amazonbot", owner: "Amazon", purpose: "search" },
  { token: "meta-externalagent", owner: "Meta", purpose: "training" },
  { token: "DuckAssistBot", owner: "DuckDuckGo", purpose: "search" },
  { token: "MistralAI-User", owner: "Mistral", purpose: "user" },
];

export type AiBotAccess = { token: string; owner: string; purpose: "training" | "search" | "user"; allowed: boolean };

export type SpeedMetric = { name: string; value: string; rating: "good" | "needs-improvement" | "poor" | null };
export type Speed =
  | { available: false; reason: string }
  | {
      available: true;
      strategy: "mobile";
      performanceScore: number | null;
      lab: SpeedMetric[];
      /** Real-user data from the Chrome UX Report, when Google has enough of it. */
      field: { scope: "page" | "origin"; metrics: SpeedMetric[] } | null;
      fieldNote: string | null;
    };

export type SchemaItem = { type: string; source: "json-ld" | "microdata"; valid: boolean; problems: string[] };
export type FixFile = { name: string; mime: string; content: string; why: string };

export type VisibilityReport = ShieldReport & {
  speed: Speed;
  aiBots: AiBotAccess[];
  schema: SchemaItem[];
  fixKit: FixFile[];
  /** Full Site Check: the security part (same visit). */
  security: ShieldReport | null;
};
