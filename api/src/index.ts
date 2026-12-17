import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ApiError, HealthResponse } from "@nythra/shared";
import type { AppEnv } from "./lib/app-env";
import { readConfig } from "./lib/config";
import { loadConfig } from "./lib/overrides";
import type { Bindings } from "./lib/config";
import { hmacHex } from "./lib/crypto";
import { csrfGuard } from "./lib/guard";
import { browserCookie, loadSession } from "./lib/session";
import { touchBrowser } from "./lib/owner";
import { account } from "./routes/account";
import { admin } from "./routes/admin";
import { auth } from "./routes/auth";
import { chat } from "./routes/chat";
import { dev } from "./routes/dev";
import { status } from "./routes/status";
import { files } from "./routes/files";
import { shield } from "./routes/shield";
import { visibility } from "./routes/visibility";
import { studio } from "./routes/studio";
import { library, sharePage } from "./routes/library";
import { guardian } from "./routes/guardian";
import { reports } from "./routes/reports";
import { browserLink } from "./routes/browser-link";
import { tasks } from "./routes/tasks";
import { cleanUp, isHousekeepingRun } from "./tasks/cleanup";
import { dispatchDue } from "./watchers/workflow";
import { watchers } from "./routes/watchers";
import { trade } from "./routes/trade";
import { recipes } from "./routes/recipes";
import { docsAddress } from "./docs-site";

export { TaskWorkflow } from "./tasks/workflow";
export { WatchWorkflow } from "./watchers/workflow";

const api = new Hono<AppEnv>().basePath("/api");

// API responses are never cached, never sniffed and never framed (pages the Worker renders set their own policy).
api.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  if (!c.res.headers.has("Content-Security-Policy")) c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  if (!c.res.headers.has("Referrer-Policy")) c.header("Referrer-Policy", "no-referrer");
});

// Configuration, hashed client IP and the current session, for every route.
api.use("*", async (c, next) => {
  const config = await loadConfig(c.env);
  c.set("config", config);
  const ip = c.req.header("CF-Connecting-IP");
  c.set("ipKey", ip && config.sessionSecret ? await hmacHex(config.sessionSecret, `ip:${ip}`) : "unknown");
  c.set("session", null);
  // The browser's id is made on its first request, and renewed whenever a page loads its status.
  const renew = c.req.method === "GET" && (c.req.path === "/api/me" || c.req.path === "/api/status");
  const raw = await browserCookie(c, renew);
  const guestKey = raw && config.sessionSecret ? await hmacHex(config.sessionSecret, `guest:${raw}`) : null;
  c.set("guestKey", guestKey);
  if (guestKey) c.executionCtx.waitUntil(touchBrowser(c.env.DB, `guest:${guestKey}`, Date.now()).catch(() => undefined));
  await next();
});

api.use("*", csrfGuard);
// Small bodies everywhere, except where a guest sends their conversation from the tab (up to 60,000 characters).
const tooLarge = bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json<ApiError>({ error: "Request is too large." }, 413) });
// A screenshot for Design Review (resized in the browser first).
const imageSized = bodyLimit({ maxSize: 6 * 1024 * 1024, onError: (c) => c.json<ApiError>({ error: "The image is too large." }, 413) });
// A saved result (up to the Library's item size, plus JSON overhead).
const librarySized = bodyLimit({ maxSize: 320 * 1024, onError: (c) => c.json<ApiError>({ error: "This result is too large for the Library." }, 413) });
const conversationSized = bodyLimit({
  maxSize: 256 * 1024,
  onError: (c) => c.json<ApiError>({ error: "Request is too large." }, 413),
});
api.use("*", async (c, next) => {
  const path = c.req.path;
  if (path === "/api/studio/review") return imageSized(c, next);
  if (path === "/api/library") return librarySized(c, next);
  return path === "/api/chat" || path === "/api/tasks" ? conversationSized(c, next) : tooLarge(c, next);
});

api.use("*", async (c, next) => {
  c.set("session", await loadSession(c));
  await next();
});

/** Live health: the database check is a real query, not a constant. */
api.get("/health", async (c) => {
  const started = Date.now();
  let database: HealthResponse["database"];
  try {
    const { results } = await c.env.DB.prepare("SELECT name FROM d1_migrations ORDER BY id").all<{ name: string }>();
    database = { ok: true, latencyMs: Date.now() - started, migrations: results.map((row) => row.name) };
  } catch (error) {
    database = {
      ok: false,
      latencyMs: Date.now() - started,
      migrations: [],
      error: error instanceof Error ? error.message : "Query failed",
    };
  }

  const body: HealthResponse = {
    ok: database.ok,
    version: c.env.APP_VERSION,
    time: new Date().toISOString(),
    database,
  };
  return c.json(body, database.ok ? 200 : 503);
});

api.route("/auth", auth);
api.route("/", account);
api.route("/", status);
api.route("/", chat);
api.route("/", tasks);
api.route("/", files);
api.route("/", watchers);
api.route("/", shield);
api.route("/", visibility);
api.route("/", studio);
api.route("/", library);
api.route("/", reports);
api.route("/", browserLink);
api.route("/", trade);
api.route("/", recipes);
api.route("/admin", admin);
api.route("/guardian", guardian);
api.route("/dev", dev);

api.notFound((c) => c.json<ApiError>({ error: "Not found" }, 404));

api.onError((error, c) => {
  console.error(error);
  return c.json<ApiError>({ error: "Internal error" }, 500);
});

export default {
  fetch(request, env, ctx) {
    // Only /api/*, /s/* and /docs reach the Worker (run_worker_first); everything else is a static file.
    const url = new URL(request.url);
    if (url.pathname === "/docs" || url.pathname.startsWith("/docs/")) {
      // The Docs live on their own host in production; elsewhere they are this build's /docs pages.
      if (!env.DOCS_ORIGIN) return env.ASSETS.fetch(request);
      return new Response(null, { status: 301, headers: { Location: docsAddress(url.pathname, url.search, env.DOCS_ORIGIN), "Cache-Control": "public, max-age=86400" } });
    }
    if (url.pathname.startsWith("/s/") && (request.method === "GET" || request.method === "HEAD")) {
      const config = readConfig(env);
      return sharePage(request, env, config.sessionSecret, config.primaryOrigin ?? url.origin);
    }
    return api.fetch(request, env, ctx);
  },
  /** Daily housekeeping (cron in wrangler.jsonc). */
  async scheduled(controller, env, ctx) {
    // One trigger every 15 minutes (the free plan allows 5 cron triggers per account): watcher checks
    // that are due, and housekeeping once a day on the 03:00 UTC run (or when triggered by hand).
    const { limits } = await loadConfig(env);
    ctx.waitUntil(dispatchDue(env, limits.watchers.perDispatch));
    if (controller.cron !== "*/15 * * * *" || isHousekeepingRun(controller.scheduledTime)) ctx.waitUntil(cleanUp(env));
  },
} satisfies ExportedHandler<Bindings>;
