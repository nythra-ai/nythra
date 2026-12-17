import { Hono } from "hono";
import { DEFAULT_TASK_PERMISSIONS, checkMemoryNote, checkRecipe } from "@nythra/shared";
import type { MemoryNote, MemoryResponse, Recipe, RecipeTarget, RecipesResponse } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { randomToken } from "../lib/crypto";
import { fail, readJson } from "../lib/http";
import { NO_OWNER, ownerKey } from "../lib/owner";

/** Recipes and "What Nythra remembers": small things a browser writes itself and keeps. */
export const recipes = new Hono<AppEnv>();

type RecipeRow = { id: string; title: string; target: RecipeTarget; template: string; created_at: number; updated_at: number };
type MemoryRow = { id: string; text: string; created_at: number; updated_at: number };

const toRecipe = (row: RecipeRow): Recipe => ({
  id: row.id,
  title: row.title,
  target: row.target,
  template: row.template,
  createdAt: new Date(row.created_at).toISOString(),
  updatedAt: new Date(row.updated_at).toISOString(),
});

const toNote = (row: MemoryRow): MemoryNote => ({
  id: row.id,
  text: row.text,
  createdAt: new Date(row.created_at).toISOString(),
  updatedAt: new Date(row.updated_at).toISOString(),
});

const validId = (id: string) => /^[A-Za-z0-9_-]{8,64}$/.test(id);

recipes.get("/recipes", async (c) => {
  const owner = ownerKey(c);
  if (!owner) return fail(c, 401, NO_OWNER);
  const { results } = await c.env.DB.prepare(
    "SELECT id, title, target, template, created_at, updated_at FROM recipes WHERE owner = ?1 ORDER BY updated_at DESC",
  )
    .bind(owner)
    .all<RecipeRow>();
  return c.json<RecipesResponse>({ recipes: results.map(toRecipe), limit: c.var.config.limits.recipes.perBrowser });
});

recipes.post("/recipes", async (c) => {
  const owner = ownerKey(c);
  if (!owner) return fail(c, 401, NO_OWNER);
  const checked = checkRecipe((await readJson(c)) ?? {});
  if (!checked.ok) return fail(c, 400, checked.error);
  const { title, target, template } = checked.recipe;
  const id = randomToken(12);
  const now = Date.now();
  const limit = c.var.config.limits.recipes.perBrowser;
  // The count check and the insert are one statement, so two saves at once cannot pass the limit.
  const inserted = await c.env.DB.prepare(
    `INSERT INTO recipes (id, owner, title, target, template, created_at, updated_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?6 WHERE (SELECT COUNT(*) FROM recipes WHERE owner = ?2) < ?7`,
  )
    .bind(id, owner, title, target, template, now, limit)
    .run();
  if (!inserted.meta.changes) return fail(c, 409, `You have ${limit} recipes, the most this browser keeps. Delete one to make room.`);
  return c.json<{ recipe: Recipe }>({ recipe: toRecipe({ id, title, target, template, created_at: now, updated_at: now }) }, 201);
});

recipes.put("/recipes/:id", async (c) => {
  const owner = ownerKey(c);
  if (!owner) return fail(c, 401, NO_OWNER);
  const id = c.req.param("id");
  if (!validId(id)) return fail(c, 404, "That recipe was not found.");
  const checked = checkRecipe((await readJson(c)) ?? {});
  if (!checked.ok) return fail(c, 400, checked.error);
  const { title, target, template } = checked.recipe;
  const row = await c.env.DB.prepare(
    "UPDATE recipes SET title = ?3, target = ?4, template = ?5, updated_at = ?6 WHERE id = ?1 AND owner = ?2 RETURNING id, title, target, template, created_at, updated_at",
  )
    .bind(id, owner, title, target, template, Date.now())
    .first<RecipeRow>();
  if (!row) return fail(c, 404, "That recipe was not found.");
  return c.json<{ recipe: Recipe }>({ recipe: toRecipe(row) });
});

recipes.delete("/recipes/:id", async (c) => {
  const owner = ownerKey(c);
  if (!owner) return fail(c, 401, NO_OWNER);
  const removed = await c.env.DB.prepare("DELETE FROM recipes WHERE id = ?1 AND owner = ?2").bind(c.req.param("id"), owner).run();
  if (!removed.meta.changes) return fail(c, 404, "That recipe was not found.");
  return c.json({ ok: true });
});

/* ---------- What Nythra remembers ---------- */

/** Whether this browser lets chat use its notes (on unless switched off). */
export async function memoryInUse(db: D1Database, owner: string): Promise<boolean> {
  const row = await db.prepare("SELECT use_memory FROM browser_prefs WHERE owner = ?1").bind(owner).first<{ use_memory: number }>();
  return row ? row.use_memory === 1 : true;
}

/** The notes chat sends with a question: none while memory is off. Oldest first. */
export async function notesForChat(db: D1Database, owner: string | null): Promise<string[]> {
  if (!owner || !(await memoryInUse(db, owner))) return [];
  const { results } = await db.prepare("SELECT text FROM memories WHERE owner = ?1 ORDER BY created_at").bind(owner).all<{ text: string }>();
  return results.map((row) => row.text);
}

async function memoryState(c: { env: AppEnv["Bindings"]; var: AppEnv["Variables"] }, owner: string): Promise<MemoryResponse> {
  const [{ results }, useInChat] = await Promise.all([
    c.env.DB.prepare("SELECT id, text, created_at, updated_at FROM memories WHERE owner = ?1 ORDER BY created_at").bind(owner).all<MemoryRow>(),
    memoryInUse(c.env.DB, owner),
  ]);
  return { notes: results.map(toNote), useInChat, limit: c.var.config.limits.memory.perBrowser };
}

recipes.get("/memory", async (c) => {
  const owner = ownerKey(c);
  if (!owner) return fail(c, 401, NO_OWNER);
  return c.json<MemoryResponse>(await memoryState(c, owner));
});

recipes.post("/memory", async (c) => {
  const owner = ownerKey(c);
  if (!owner) return fail(c, 401, NO_OWNER);
  const checked = checkMemoryNote((await readJson(c))?.text);
  if (!checked.ok) return fail(c, 400, checked.error);
  const now = Date.now();
  const limit = c.var.config.limits.memory.perBrowser;
  const inserted = await c.env.DB.prepare(
    `INSERT INTO memories (id, owner, text, created_at, updated_at)
     SELECT ?1, ?2, ?3, ?4, ?4 WHERE (SELECT COUNT(*) FROM memories WHERE owner = ?2) < ?5`,
  )
    .bind(randomToken(12), owner, checked.text, now, limit)
    .run();
  if (!inserted.meta.changes) return fail(c, 409, `Nythra already remembers ${limit} notes for this browser. Delete one to make room.`);
  return c.json<MemoryResponse>(await memoryState(c, owner), 201);
});

recipes.put("/memory/settings", async (c) => {
  const owner = ownerKey(c);
  if (!owner) return fail(c, 401, NO_OWNER);
  const body = await readJson(c);
  if (typeof body?.useInChat !== "boolean") return fail(c, 400, "Say whether chat should use these notes.");
  await c.env.DB.prepare(
    `INSERT INTO browser_prefs (owner, task_permissions, plan_small_tasks, use_memory, updated_at)
     VALUES (?1, ?2, 1, ?3, ?4)
     ON CONFLICT(owner) DO UPDATE SET use_memory = ?3, updated_at = ?4`,
  )
    .bind(owner, JSON.stringify(DEFAULT_TASK_PERMISSIONS), body.useInChat ? 1 : 0, Date.now())
    .run();
  return c.json<MemoryResponse>(await memoryState(c, owner));
});

recipes.put("/memory/:id", async (c) => {
  const owner = ownerKey(c);
  if (!owner) return fail(c, 401, NO_OWNER);
  const checked = checkMemoryNote((await readJson(c))?.text);
  if (!checked.ok) return fail(c, 400, checked.error);
  const changed = await c.env.DB.prepare("UPDATE memories SET text = ?3, updated_at = ?4 WHERE id = ?1 AND owner = ?2")
    .bind(c.req.param("id"), owner, checked.text, Date.now())
    .run();
  if (!changed.meta.changes) return fail(c, 404, "That note was not found.");
  return c.json<MemoryResponse>(await memoryState(c, owner));
});

recipes.delete("/memory/:id", async (c) => {
  const owner = ownerKey(c);
  if (!owner) return fail(c, 401, NO_OWNER);
  const removed = await c.env.DB.prepare("DELETE FROM memories WHERE id = ?1 AND owner = ?2").bind(c.req.param("id"), owner).run();
  if (!removed.meta.changes) return fail(c, 404, "That note was not found.");
  return c.json<MemoryResponse>(await memoryState(c, owner));
});
