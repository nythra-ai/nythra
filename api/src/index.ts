import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ApiError, HealthResponse } from "@nythra/shared";
import type { AppEnv } from "./lib/app-env";
import { readConfig } from "./lib/config";
import type { Bindings } from "./lib/config";
import { hmacHex } from "./lib/crypto";
import { csrfGuard } from "./lib/guard";
import { loadSession } from "./lib/session";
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
import { tasks } from "./routes/tasks";
import { cleanUp } from "./tasks/cleanup";
import { dispatchDue } from "./watchers/workflow";
import { watchers } from "./routes/watchers";

export { TaskWorkflow } from "./tasks/workflow";
export { WatchWorkflow } from "./watchers/workflow";

const api = new Hono<AppEnv>().basePath("/api");

// API responses are never cached and never sniffed.
api.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
});

// Configuration, hashed client IP and the current session, for every route.
api.use("*", async (c, next) => {
  const config = readConfig(c.env);
  c.set("config", config);
  const ip = c.req.header("CF-Connecting-IP");
  c.set("ipKey", ip && config.sessionSecret ? await hmacHex(config.sessionSecret, `ip:${ip}`) : "unknown");
  c.set("session", null);
  await next();
});

api.use("*", csrfGuard);
// Small bodies everywhere, except where a guest sends their conversation from the tab (up to 60,000 characters).
const tooLarge = bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json<ApiError>({ error: "Request is too large." }, 413) });
// A screenshot for Design Review (resized in the browser first).
const imageSized = bodyLimit({ maxSize: 6 * 1024 * 1024, onError: (c) => c.json<ApiError>({ error: "The image is too large." }, 413) });
const conversationSized = bodyLimit({
  maxSize: 256 * 1024,
  onError: (c) => c.json<ApiError>({ error: "Request is too large." }, 413),
});
api.use("*", async (c, next) => {
  const path = c.req.path;
  if (path === "/api/studio/review") return imageSized(c, next);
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
api.route("/admin", admin);
api.route("/dev", dev);

api.notFound((c) => c.json<ApiError>({ error: "Not found" }, 404));

api.onError((error, c) => {
  console.error(error);
  return c.json<ApiError>({ error: "Internal error" }, 500);
});

export default {
  fetch(request, env, ctx) {
    // Only /api/* reaches the Worker (run_worker_first); everything else is a static file.
    return api.fetch(request, env, ctx);
  },
  /** Daily housekeeping (cron in wrangler.jsonc). */
  async scheduled(controller, env, ctx) {
    // Every 15 minutes: watcher checks that are due. Daily (or when triggered by hand): housekeeping too.
    const { limits } = readConfig(env);
    ctx.waitUntil(dispatchDue(env, limits.watchers.perDispatch));
    if (controller.cron !== "*/15 * * * *") ctx.waitUntil(cleanUp(env));
  },
} satisfies ExportedHandler<Bindings>;
