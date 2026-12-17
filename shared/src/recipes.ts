import { CHAT_LIMITS } from "./api";
import { TASK_TEXT_LIMITS } from "./tasks";

/**
 * Recipes: questions a person asks again and again, kept as a template with {blanks}.
 * Using one only fills a workspace's form; nothing runs until the person presses its button.
 */
export const RECIPE_TARGETS = ["research", "chat"] as const;
export type RecipeTarget = (typeof RECIPE_TARGETS)[number];

export const RECIPE_TARGET_LABELS: Record<RecipeTarget, string> = {
  research: "Research Desk",
  chat: "Chat",
};

export const RECIPE_TEXT_LIMITS = {
  titleChars: 80,
  /** A blank's name, e.g. {product}. */
  blankChars: 40,
  /** Blanks one recipe may have. */
  blanks: 6,
  /** What one blank may be filled with. */
  valueChars: 300,
} as const;

/** Longest template per target: the same as the box it fills. */
export const RECIPE_TEMPLATE_CHARS: Record<RecipeTarget, number> = {
  research: TASK_TEXT_LIMITS.questionChars,
  chat: CHAT_LIMITS.messageChars,
};

export type Recipe = { id: string; title: string; target: RecipeTarget; template: string; createdAt: string; updatedAt: string };
export type RecipesResponse = { recipes: Recipe[]; limit: number };
export type SaveRecipeRequest = { title: string; target: RecipeTarget; template: string };

export const isRecipeTarget = (value: unknown): value is RecipeTarget => RECIPE_TARGETS.includes(value as RecipeTarget);

const BLANK = /\{([^{}\n]{1,80})\}/g;

/** The blanks of a template, in order, each once: "Compare {tool} and {other tool}" → ["tool", "other tool"]. */
export function recipeBlanks(template: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const match of template.matchAll(BLANK)) {
    const name = (match[1] ?? "").replace(/\s+/g, " ").trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    names.push(name);
  }
  return names;
}

/** The template with every blank filled. Blanks left empty keep their {name}. */
export function fillRecipe(template: string, values: Record<string, string>): string {
  const byName = new Map(Object.entries(values).map(([name, value]) => [name.replace(/\s+/g, " ").trim().toLowerCase(), value.trim()]));
  return template.replace(BLANK, (whole, raw: string) => {
    const value = byName.get(raw.replace(/\s+/g, " ").trim().toLowerCase());
    return value ? value : whole;
  });
}

/** Cleaned recipe, or the reason it cannot be saved. Used by the browser and the Worker. */
export function checkRecipe(input: { title?: unknown; target?: unknown; template?: unknown }):
  | { ok: true; recipe: SaveRecipeRequest }
  | { ok: false; error: string } {
  if (!isRecipeTarget(input.target)) return { ok: false, error: "Choose where the recipe opens: Research Desk or Chat." };
  const title = typeof input.title === "string" ? input.title.replace(/\s+/g, " ").trim() : "";
  if (!title) return { ok: false, error: "Give the recipe a name." };
  if (title.length > RECIPE_TEXT_LIMITS.titleChars) return { ok: false, error: `Keep the name under ${RECIPE_TEXT_LIMITS.titleChars} characters.` };
  const template = typeof input.template === "string" ? input.template.replace(/\r\n?/g, "\n").trim() : "";
  if (template.length < 8) return { ok: false, error: "Write the question the recipe should ask (at least 8 characters)." };
  const most = RECIPE_TEMPLATE_CHARS[input.target];
  if (template.length > most) return { ok: false, error: `${RECIPE_TARGET_LABELS[input.target]} takes at most ${most} characters.` };
  const names = recipeBlanks(template);
  if (names.length > RECIPE_TEXT_LIMITS.blanks) return { ok: false, error: `A recipe can have at most ${RECIPE_TEXT_LIMITS.blanks} {blanks}.` };
  if (names.some((name) => name.length > RECIPE_TEXT_LIMITS.blankChars))
    return { ok: false, error: `Keep each {blank} name under ${RECIPE_TEXT_LIMITS.blankChars} characters.` };
  return { ok: true, recipe: { title, target: input.target, template } };
}

/* ---------- Memory ---------- */

export const MEMORY_TEXT_LIMITS = { chars: 300 } as const;

export type MemoryNote = { id: string; text: string; createdAt: string; updatedAt: string };
export type MemoryResponse = { notes: MemoryNote[]; useInChat: boolean; limit: number };

/** A note as it will be kept (one line of plain words), or the reason it cannot be. */
export function checkMemoryNote(input: unknown): { ok: true; text: string } | { ok: false; error: string } {
  const text = typeof input === "string" ? input.replace(/\s+/g, " ").trim() : "";
  if (text.length < 3) return { ok: false, error: "Write what Nythra should remember." };
  if (text.length > MEMORY_TEXT_LIMITS.chars) return { ok: false, error: `Keep each note under ${MEMORY_TEXT_LIMITS.chars} characters.` };
  return { ok: true, text };
}
