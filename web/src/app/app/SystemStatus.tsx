"use client";

import { useCallback, useEffect, useState } from "react";
import type { HealthResponse } from "@nythra/shared";
import styles from "./app.module.css";

type State =
  | { kind: "loading" }
  | { kind: "ready"; health: HealthResponse; checkedAt: number }
  | { kind: "unreachable"; message: string; checkedAt: number };

async function fetchHealth(): Promise<State> {
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    if (!response.ok) {
      return { kind: "unreachable", message: `The API answered ${response.status}.`, checkedAt: Date.now() };
    }
    return { kind: "ready", health: (await response.json()) as HealthResponse, checkedAt: Date.now() };
  } catch {
    return { kind: "unreachable", message: "The API could not be reached.", checkedAt: Date.now() };
  }
}

/** Live status of the API and database, read from /api/health. */
export function SystemStatus() {
  const [state, setState] = useState<State>({ kind: "loading" });

  const check = useCallback(() => {
    setState({ kind: "loading" });
    fetchHealth().then(setState);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchHealth().then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className={styles.card} aria-labelledby="status-title" aria-busy={state.kind === "loading"}>
      <div className={styles.cardHead}>
        <h2 id="status-title">System status</h2>
        <button type="button" className={styles.button} onClick={check} disabled={state.kind === "loading"}>
          Check again
        </button>
      </div>

      <div aria-live="polite">
        {state.kind === "loading" && <p className={styles.muted}>Checking…</p>}

        {state.kind === "unreachable" && (
          <dl className={styles.rows}>
            <Row label="API" value="Unreachable" tone="bad" testId="status-api" />
            <Row label="Detail" value={state.message} />
          </dl>
        )}

        {state.kind === "ready" && (
          <dl className={styles.rows}>
            <Row
              label="API"
              value={state.health.ok ? "Connected" : "Degraded"}
              tone={state.health.ok ? "good" : "bad"}
              testId="status-api"
            />
            <Row label="Version" value={state.health.version} testId="status-version" />
            <Row label="Server time (UTC)" value={state.health.time} testId="status-time" />
            <Row
              label="Database"
              value={
                state.health.database.ok
                  ? `OK · ${state.health.database.latencyMs} ms`
                  : `Error · ${state.health.database.error ?? "unknown"}`
              }
              tone={state.health.database.ok ? "good" : "bad"}
              testId="status-db"
            />
            <Row
              label="Migrations"
              value={state.health.database.migrations.join(", ") || "None applied"}
              testId="status-migrations"
            />
          </dl>
        )}
      </div>
    </section>
  );
}

function Row({
  label,
  value,
  tone,
  testId,
}: {
  label: string;
  value: string;
  tone?: "good" | "bad";
  testId?: string;
}) {
  return (
    <div className={styles.row}>
      <dt>{label}</dt>
      <dd data-testid={testId} className={tone ? styles[tone] : undefined}>
        {value}
      </dd>
    </div>
  );
}
