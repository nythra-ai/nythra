import type { ApiError } from "@nythra/shared";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

async function parse<T>(response: Response): Promise<ApiResult<T>> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (response.ok) return { ok: true, data: body as T };
  const error = (body as ApiError | null)?.error ?? `Something went wrong (${response.status}).`;
  return { ok: false, status: response.status, error };
}

const OFFLINE = "Nythra could not be reached. Check your connection and try again.";

/** GET from the same-origin API. */
export async function apiGet<T>(path: string): Promise<ApiResult<T>> {
  try {
    return await parse<T>(await fetch(`/api${path}`, { cache: "no-store", credentials: "same-origin" }));
  } catch {
    return { ok: false, status: 0, error: OFFLINE };
  }
}

/** POST JSON to the same-origin API (the API only accepts JSON for changes). */
export function apiPost<T>(path: string, body: unknown = {}): Promise<ApiResult<T>> {
  return apiSend<T>("POST", path, body);
}

/** Any change (POST, PATCH, DELETE), always as JSON. */
export async function apiSend<T>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body: unknown = {}): Promise<ApiResult<T>> {
  try {
    return await parse<T>(
      await fetch(`/api${path}`, {
        method,
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  } catch {
    return { ok: false, status: 0, error: OFFLINE };
  }
}
