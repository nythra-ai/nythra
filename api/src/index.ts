import { Hono } from "hono";
import type { ApiError, HealthResponse } from "@nythra/shared";

type AppEnv = { Bindings: Env };

const api = new Hono<AppEnv>().basePath("/api");

// API responses are never cached and never framed.
api.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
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
} satisfies ExportedHandler<Env>;
