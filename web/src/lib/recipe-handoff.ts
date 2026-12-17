import type { WatcherKind, WatcherSchedule } from "@nythra/shared";

/**
 * Recipes fill a workspace's form; the person still presses its button (and approves any plan).
 * What they typed travels in sessionStorage for this tab, never in the URL.
 */
export type RecipeFill =
  | { to: "research"; question: string }
  | { to: "chat"; prompt: string }
  | { to: "watchers"; kind: WatcherKind; topic?: string; topics?: string[]; urls?: string[]; site?: string; name?: string; schedule?: WatcherSchedule }
  | { to: "visibility"; url: string };

const KEY = "nythra.recipe";
export const RECIPE_PATHS: Record<RecipeFill["to"], string> = {
  research: "/app/research",
  chat: "/app/chat",
  watchers: "/app/watchers",
  visibility: "/app/visibility",
};

export function handOffRecipe(fill: RecipeFill, navigate: (href: string) => void) {
  sessionStorage.setItem(KEY, JSON.stringify(fill));
  navigate(`${RECIPE_PATHS[fill.to]}?recipe=1`);
}

/** The waiting fill for this workspace, without removing it (safe in a state initializer). */
export function peekRecipe<T extends RecipeFill["to"]>(to: T): Extract<RecipeFill, { to: T }> | null {
  if (typeof window === "undefined") return null;
  try {
    const fill = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as RecipeFill | null;
    return fill?.to === to ? (fill as Extract<RecipeFill, { to: T }>) : null;
  } catch {
    return null;
  }
}

/** Removes the fill once the form has it. */
export function clearRecipe() {
  sessionStorage.removeItem(KEY);
}
