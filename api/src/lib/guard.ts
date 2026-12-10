import type { MiddlewareHandler } from "hono";
import type { ApiError } from "@nythra/shared";
import type { AppEnv } from "./app-env";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Decides whether a state-changing request may come from where it says it comes from.
 * Pure, so it is unit tested.
 */
export function isAllowedMutation(input: {
  method: string;
  contentType: string | undefined;
  origin: string | undefined;
  secFetchSite: string | undefined;
  requestOrigin: string;
  allowedOrigins: string[];
}): boolean {
  if (SAFE_METHODS.has(input.method)) return true;
  // JSON only: cross-site forms cannot send it without a CORS preflight, which we never grant.
  const type = (input.contentType ?? "").split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") return false;
  if (input.origin) {
    return input.origin === input.requestOrigin || input.allowedOrigins.includes(input.origin);
  }
  // No Origin header: only a browser that says it is same-origin.
  return input.secFetchSite === "same-origin";
}

/** CSRF protection for every request that can change data. */
export const csrfGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  const allowed = isAllowedMutation({
    method: c.req.method,
    contentType: c.req.header("Content-Type"),
    origin: c.req.header("Origin"),
    secFetchSite: c.req.header("Sec-Fetch-Site"),
    requestOrigin: new URL(c.req.url).origin,
    allowedOrigins: c.var.config.allowedOrigins,
  });
  if (!allowed) return c.json<ApiError>({ error: "This request was blocked." }, 403);
  await next();
};
