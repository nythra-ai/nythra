import type { Context } from "hono";
import type { ApiError } from "@nythra/shared";
import type { AppEnv } from "./app-env";

export function fail(c: Context<AppEnv>, status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 502 | 503, error: string) {
  return c.json<ApiError>({ error }, status);
}

export function tooMany(c: Context<AppEnv>, retryAfterSeconds: number, error: string) {
  c.header("Retry-After", String(retryAfterSeconds));
  return fail(c, 429, error);
}

/** Reads a small JSON object body; anything else is null. */
export async function readJson(c: Context<AppEnv>): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await c.req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
