import { Hono } from "hono";
import { LIBRARY_KINDS, isLibraryKind } from "@nythra/shared";
import type { LibraryItemSummary, LibraryKind, LibraryResponse } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { randomToken, sha256Hex } from "../lib/crypto";
import { fail, readJson } from "../lib/http";
import { NO_OWNER, ownerOf } from "../lib/owner";
import { canonicalJson, checkSeal, contentHash, signItem, verifyItem } from "../library/seal";
import { PAGE_HEADERS, notFoundPage, renderItemPage } from "../library/render";

/** Library: results a signed-in person saved, and their share links. */
export const library = new Hono<AppEnv>();

/** Kinds only the Worker can produce: they must arrive with a valid seal. */
const SERVER_ONLY: LibraryKind[] = ["visibility-report", "design-review"];

export type ItemRow = {
  id: string;
  owner: string;
  user_id: string | null;
  workspace: string;
  kind: LibraryKind;
  title: string;
  content: string;
  bytes: number;
  origin: "server" | "browser";
  produced_at: number;
  created_at: number;
  content_hash: string;
  signature: string;
};

const fieldsOf = (row: ItemRow) => ({
  id: row.id,
  // Signed with the account id for accounts (as before guests could save), the owner key for guests.
  userId: row.user_id ?? row.owner,
  kind: row.kind,
  origin: row.origin,
  producedAt: row.produced_at,
  contentHash: row.content_hash,
  content: row.content,
  signature: row.signature,
});

/** Parses stored content for display; broken JSON shows as empty. */
function parsed(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    return {};
  }
}

/** The minimum shape each kind must have, so the Library never keeps junk. Pure. */
export function contentProblem(kind: LibraryKind, content: unknown): string | null {
  if (!content || typeof content !== "object" || Array.isArray(content)) return "The result is missing.";
  const value = content as Record<string, unknown>;
  const need = (keys: string[]) => (keys.every((key) => key in value) ? null : "This does not look like a result Nythra made.");
  switch (kind) {
    case "shield-report":
    case "visibility-report":
      return need(["kind", "target", "findings", "score", "grade"]);
    case "design-review":
      return need(["overall", "dimensions", "summary"]);
    case "slop-check":
      return need(["target", "lights", "findings"]);
    case "file-answer":
      return need(["question", "formula", "table"]);
    case "research-report":
      return need(["question", "sections", "sources"]);
  }
}

const itemLimit = (c: { var: AppEnv["Variables"] }, owner: string) => (void owner, c.var.config.limits.library.itemsPerBrowser);

library.get("/library", async (c) => {
  const who = await ownerOf(c);
  if (!who) return fail(c, 401, NO_OWNER);
  const q = (c.req.query("q") ?? "").trim().slice(0, 100);
  const workspace = c.req.query("workspace") ?? "";
  const { results } = await c.env.DB.prepare(
    `SELECT i.id, i.workspace, i.kind, i.title, i.bytes, i.origin, i.produced_at, i.created_at, s.created_at AS shared_at, s.views
     FROM library_items i LEFT JOIN shares s ON s.item_id = i.id
     WHERE i.owner = ?1 AND (?2 = '' OR instr(lower(i.title), lower(?2)) > 0) AND (?3 = '' OR i.workspace = ?3)
     ORDER BY i.created_at DESC`,
  )
    .bind(who.owner, q, workspace)
    .all<Omit<ItemRow, "content" | "content_hash" | "signature" | "user_id"> & { shared_at: number | null; views: number | null }>();
  return c.json<LibraryResponse>({
    limit: itemLimit(c, who.owner),
    items: results.map<LibraryItemSummary>((row) => ({
      id: row.id,
      workspace: row.workspace as LibraryItemSummary["workspace"],
      kind: row.kind,
      title: row.title,
      bytes: row.bytes,
      origin: row.origin,
      producedAt: new Date(row.produced_at).toISOString(),
      createdAt: new Date(row.created_at).toISOString(),
      shared: row.shared_at ? { since: new Date(row.shared_at).toISOString(), views: row.views ?? 0 } : null,
    })),
  });
});

library.post("/library", async (c) => {
  const { config } = c.var;
  const who = await ownerOf(c);
  if (!who) return fail(c, 401, NO_OWNER);
  const secret = config.sessionSecret!;
  const body = await readJson(c);
  const kind = body?.kind;
  if (!isLibraryKind(kind)) return fail(c, 400, "Unknown kind of result.");
  const now = Date.now();
  let title: string;
  let content: unknown;
  let origin: "server" | "browser";
  let producedAt: number;

  if (kind === "research-report") {
    // Read from the finished task itself: nothing the browser sends is trusted.
    const taskId = typeof body?.taskId === "string" ? body.taskId.slice(0, 64) : "";
    const task = await c.env.DB.prepare("SELECT title, report, finished_at FROM tasks WHERE id = ?1 AND owner = ?2 AND kind = 'research' AND status = 'done'")
      .bind(taskId, who.owner)
      .first<{ title: string; report: string | null; finished_at: number | null }>();
    if (!task?.report) return fail(c, 404, "That research report was not found.");
    content = JSON.parse(task.report);
    title = ((content as { title?: string }).title ?? task.title).slice(0, 200);
    origin = "server";
    producedAt = task.finished_at ?? now;
  } else {
    content = body?.content;
    title = typeof body?.title === "string" ? body.title.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    if (!title) return fail(c, 400, "Give the result a title.");
    const sealedAt = body?.seal ? await checkSeal(secret, kind, content, body.seal) : null;
    if (body?.seal && sealedAt === null) return fail(c, 422, "This result was changed after Nythra made it, so it cannot be saved as verified.");
    if (SERVER_ONLY.includes(kind) && sealedAt === null) return fail(c, 422, "Only results Nythra produced can be saved here.");
    origin = sealedAt === null ? "browser" : "server";
    producedAt = sealedAt ?? now;
  }

  const problem = contentProblem(kind, content);
  if (problem) return fail(c, 400, problem);
  const json = canonicalJson(content);
  const bytes = new TextEncoder().encode(json).length;
  if (bytes > config.limits.library.maxItemBytes) return fail(c, 413, `This result is larger than ${Math.round(config.limits.library.maxItemBytes / 1024)} KB, the most the Library keeps.`);

  const id = randomToken(12);
  const hash = await contentHash(content);
  const signer = who.userId ?? who.owner;
  const signature = await signItem(secret, { id, userId: signer, kind, origin, producedAt, contentHash: hash });
  const limit = itemLimit(c, who.owner);
  // The count check and the insert are one statement, so two saves at once cannot pass the limit.
  const inserted = await c.env.DB.prepare(
    `INSERT INTO library_items (id, owner, user_id, workspace, kind, title, content, bytes, origin, produced_at, created_at, content_hash, signature)
     SELECT ?1, ?14, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12
     WHERE (SELECT COUNT(*) FROM library_items WHERE owner = ?14) < ?13`,
  )
    .bind(id, who.userId, LIBRARY_KINDS[kind].workspace, kind, title, json, bytes, origin, producedAt, now, hash, signature, limit, who.owner)
    .run();
  if (!inserted.meta.changes) return fail(c, 409, `Your Library is full (${limit} results). Delete something to make room.`);
  return c.json({ id, origin }, 201);
});

async function ownItem(c: { env: AppEnv["Bindings"] }, id: string, owner: string) {
  if (id.length > 64) return null;
  return c.env.DB.prepare("SELECT * FROM library_items WHERE id = ?1 AND owner = ?2").bind(id, owner).first<ItemRow>();
}

/** The owner's preview: the same page a share link shows. */
library.get("/library/:id/view", async (c) => {
  const { config } = c.var;
  const who = await ownerOf(c);
  if (!who) return new Response(notFoundPage(), { status: 404, headers: PAGE_HEADERS });
  const row = await ownItem(c, c.req.param("id"), who.owner);
  if (!row) return new Response(notFoundPage(), { status: 404, headers: PAGE_HEADERS });
  const verified = await verifyItem(config.sessionSecret!, fieldsOf(row));
  const html = renderItemPage(
    { kind: row.kind, title: row.title, origin: row.origin, producedAt: row.produced_at, createdAt: row.created_at, content: parsed(row.content), verified },
    { preview: true, origin: config.primaryOrigin ?? new URL(c.req.url).origin },
  );
  return new Response(html, { headers: PAGE_HEADERS });
});

library.delete("/library/:id", async (c) => {
  const who = await ownerOf(c);
  if (!who) return fail(c, 401, NO_OWNER);
  const id = c.req.param("id");
  const [, removed] = await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM shares WHERE item_id = ?1 AND owner = ?2").bind(id, who.owner),
    c.env.DB.prepare("DELETE FROM library_items WHERE id = ?1 AND owner = ?2").bind(id, who.owner),
  ]);
  if (!removed?.meta.changes) return fail(c, 404, "Not found");
  return c.json({ ok: true });
});

/** A new public link (replacing any earlier one). The token is shown once; only its hash is kept. */
library.post("/library/:id/share", async (c) => {
  const { config } = c.var;
  const who = await ownerOf(c);
  if (!who) return fail(c, 401, NO_OWNER);
  const row = await ownItem(c, c.req.param("id"), who.owner);
  if (!row) return fail(c, 404, "Not found");
  const token = randomToken(24);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM shares WHERE item_id = ?1").bind(row.id),
    c.env.DB.prepare("INSERT INTO shares (token_hash, item_id, owner, created_at) VALUES (?1, ?2, ?3, ?4)").bind(await sha256Hex(token), row.id, who.owner, Date.now()),
  ]);
  const origin = config.primaryOrigin ?? new URL(c.req.url).origin;
  return c.json({ url: `${origin}/s/${token}` }, 201);
});

library.delete("/library/:id/share", async (c) => {
  const who = await ownerOf(c);
  if (!who) return fail(c, 401, NO_OWNER);
  await c.env.DB.prepare("DELETE FROM shares WHERE item_id = ?1 AND owner = ?2").bind(c.req.param("id"), who.owner).run();
  return c.json({ ok: true });
});

/** The public share page, /s/:token. Rendered by the Worker so crawlers and no-JS readers get the content (noindex). */
export async function sharePage(request: Request, env: AppEnv["Bindings"], secret: string | null, origin: string): Promise<Response> {
  const token = new URL(request.url).pathname.slice(3);
  const missing = () => new Response(notFoundPage(), { status: 404, headers: PAGE_HEADERS });
  if (!secret || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return missing();
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare("SELECT i.* FROM shares s JOIN library_items i ON i.id = s.item_id WHERE s.token_hash = ?1").bind(hash).first<ItemRow>();
  if (!row) return missing();
  await env.DB.prepare("UPDATE shares SET views = views + 1 WHERE token_hash = ?1").bind(hash).run();
  const verified = await verifyItem(secret, fieldsOf(row));
  const html = renderItemPage(
    { kind: row.kind, title: row.title, origin: row.origin, producedAt: row.produced_at, createdAt: row.created_at, content: parsed(row.content), verified },
    { origin, pageUrl: `${origin}/s/${token}` },
  );
  return new Response(request.method === "HEAD" ? null : html, { headers: PAGE_HEADERS });
}
