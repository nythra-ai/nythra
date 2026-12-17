import { fillRecipe, recipeBlanks } from "@nythra/shared";
import type { RecipeTarget } from "@nythra/shared";
import type { RecipeFill } from "@/lib/recipe-handoff";

/**
 * Built-in recipes. Each one only fills a workspace's form: the person still reads it, presses the
 * workspace's own button and, for background work, approves the plan. The chat recipes follow the idea
 * of Fabric's patterns (MIT), written in Nythra's own words.
 */
export type RecipeField = { name: string; label: string; placeholder: string; lines?: boolean };

export type BuiltInRecipe = {
  id: string;
  title: string;
  summary: string;
  workspace: RecipeFill["to"];
  fields: RecipeField[];
  /** The words that will be in the box, for templates (research and chat). */
  template?: string;
  fill: (values: Record<string, string>) => RecipeFill;
};

export const RECIPE_WORKSPACE_LABELS: Record<RecipeFill["to"], string> = {
  research: "Research Desk",
  chat: "Chat",
  watchers: "Watchers",
  visibility: "Visibility Check",
};

/** A text recipe: its {blanks} become the fields, with example answers as placeholders. */
function textRecipe(
  id: string,
  title: string,
  summary: string,
  target: RecipeTarget,
  template: string,
  examples: Record<string, string> = {},
): BuiltInRecipe {
  return {
    id,
    title,
    summary,
    workspace: target,
    template,
    fields: recipeBlanks(template).map((name) => ({ name, label: name[0]!.toUpperCase() + name.slice(1), placeholder: examples[name] ?? "" })),
    fill: (values) => (target === "research" ? { to: "research", question: fillRecipe(template, values) } : { to: "chat", prompt: fillRecipe(template, values) }),
  };
}

const lines = (value: string | undefined) =>
  (value ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

export const BUILT_IN_RECIPES: BuiltInRecipe[] = [
  textRecipe(
    "pros-cons",
    "Pros and cons, with sources",
    "The main advantages and drawbacks of one option, from recent sources, every claim checked.",
    "research",
    "What are the main advantages and disadvantages of {option} for {who it is for}, according to recent sources?",
    { option: "a four-day work week", "who it is for": "a 20-person software company" },
  ),
  textRecipe(
    "compare-two",
    "Compare two options",
    "Cost, features and known problems of two choices side by side, with citations.",
    "research",
    "How do {first option} and {second option} compare on cost, features and known problems, for {who it is for}?",
    { "first option": "Postgres", "second option": "SQLite", "who it is for": "a small web app with one server" },
  ),
  textRecipe(
    "what-changed",
    "What changed recently",
    "What is new about a topic in the last year and what it means in practice.",
    "research",
    "What has changed about {topic} in the last 12 months, and what do the changes mean in practice?",
    { topic: "the EU AI Act rules for general-purpose models" },
  ),
  textRecipe(
    "check-claim",
    "Check a claim",
    "Whether a sentence you read holds up, and what reliable sources say instead.",
    "research",
    "Is this claim accurate, and what do reliable sources say about it: \"{claim}\"?",
    { claim: "Most of the world's electricity now comes from renewables" },
  ),
  textRecipe(
    "key-points",
    "Key points of a text",
    "Five points that matter in a long text, and what it leaves out. Paste the text after the prompt.",
    "chat",
    "Summarize the text I paste below into its five most important points, one sentence each. Then say in one line what the text does not cover.\n\nText:\n",
  ),
  textRecipe(
    "action-items",
    "Action items from notes",
    "Who does what, by when, from meeting notes. Nothing invented: unknown owners are marked as not stated.",
    "chat",
    "List every action item in the notes I paste below: what has to be done, who does it and by when. Only use what the notes say; write \"not stated\" for a missing owner or date.\n\nNotes:\n",
  ),
  textRecipe(
    "weak-spots",
    "Weak spots in an argument",
    "The claims, the evidence for each and the weakest steps, fairly, strengths included.",
    "chat",
    "Read the argument I paste below. List its claims, the evidence it gives for each, and its weakest steps (missing evidence, leaps, cherry-picking). Be fair: also say what is strong.\n\nArgument:\n",
  ),
  textRecipe(
    "explain-simply",
    "Explain it simply",
    "A plain-words explanation with one everyday example, under 200 words.",
    "chat",
    "Explain {topic} in plain words for someone new to it: what it is, why it matters, and one everyday example. Keep it under 200 words.",
    { topic: "post-quantum cryptography" },
  ),
  {
    id: "competitor-week",
    title: "Weekly competitor check",
    summary: "Two to five competitor pages, compared every week; only real changes reach your inbox.",
    workspace: "watchers",
    fields: [{ name: "pages", label: "Competitor pages (2 to 5, one per line)", placeholder: "https://example.com/pricing\nhttps://example.org/pricing", lines: true }],
    fill: (values) => ({ to: "watchers", kind: "competitors", urls: lines(values.pages), schedule: "weekly" }),
  },
  {
    id: "trend-briefing",
    title: "Weekly Trend Briefing",
    summary: "The week's news on two to five topics in one briefing, every line checked against its article.",
    workspace: "watchers",
    fields: [{ name: "topics", label: "Topics (2 to 5, one per line)", placeholder: "renewable energy\nelectric vehicles", lines: true }],
    fill: (values) => ({ to: "watchers", kind: "briefing", topics: lines(values.topics), schedule: "weekly" }),
  },
  {
    id: "watch-page",
    title: "Tell me when a page changes",
    summary: "One page checked every day; dates, counters and ads are ignored so only real changes count.",
    workspace: "watchers",
    fields: [{ name: "page", label: "Page address", placeholder: "https://example.com/changelog" }],
    fill: (values) => ({ to: "watchers", kind: "page", urls: lines(values.page), schedule: "daily" }),
  },
  {
    id: "ai-ready",
    title: "Is my site ready for search and AI crawlers?",
    summary: "Titles, sitemap, robots.txt, structured data, llms.txt and which AI bots may read your site, with fix files.",
    workspace: "visibility",
    fields: [{ name: "site", label: "Your site address", placeholder: "https://example.com" }],
    fill: (values) => ({ to: "visibility", url: (values.site ?? "").trim() }),
  },
];
