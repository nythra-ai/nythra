/** Shapes of API responses, shared by the Worker and the web app. */

export type HealthResponse = {
  ok: boolean;
  version: string;
  /** Server time, ISO 8601 (UTC). */
  time: string;
  database: {
    ok: boolean;
    /** Round trip of the check query, in milliseconds. */
    latencyMs: number;
    /** Migrations applied to D1, oldest first. */
    migrations: string[];
    error?: string;
  };
};

export type ApiError = {
  error: string;
};
