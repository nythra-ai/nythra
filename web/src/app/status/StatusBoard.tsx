"use client";

import { useEffect, useState } from "react";
import type { PublicStatusResponse } from "@nythra/shared";
import { apiGet } from "@/lib/api";
import styles from "../public.module.css";

const MODE: Record<PublicStatusResponse["mode"], string> = {
  normal: "Normal",
  cheaper: "Cheaper model (most of today's AI budget is used)",
  "low-power": "Low-power: free model (today's AI budget is used up)",
};
const STATE: Record<string, string> = { operational: "Working", degraded: "Limited", unavailable: "Unavailable" };

export function StatusBoard() {
  const [data, setData] = useState<PublicStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      apiGet<PublicStatusResponse>("/status/public").then((result) => {
        if (!live) return;
        if (result.ok) {
          setData(result.data);
          setError(null);
        } else setError(result.error);
      });
    void load();
    const timer = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  if (error && !data)
    return (
      <section className={styles.card} data-testid="status-api" data-ok="no">
        <p className={styles.unavailable}>The API could not be reached: {error}</p>
      </section>
    );
  if (!data) return <p className={styles.muted}>Checking…</p>;

  return (
    <>
      <section className={styles.section} aria-labelledby="system-title">
        <h2 id="system-title">System</h2>
        <ul className={`${styles.card} ${styles.rows}`}>
          <li className={styles.row} data-testid="status-api" data-ok={data.api.ok ? "yes" : "no"}>
            <span>API and database</span>
            <span className={`${styles.state} ${data.api.ok ? styles.operational : styles.unavailable}`}>
              {data.api.ok ? `Working (${data.api.databaseMs} ms)` : "Database not answering"}
            </span>
          </li>
          <li className={styles.row} data-testid="status-paused" data-paused={data.paused ? "yes" : "no"}>
            <span>Paid calls (AI and web search)</span>
            <span className={`${styles.state} ${data.paused ? styles.unavailable : styles.operational}`}>
              {data.paused ? `Paused by the operators${data.pausedSince ? ` since ${new Date(data.pausedSince).toLocaleString("en")}` : ""}` : "Running"}
            </span>
          </li>
          <li className={styles.row} data-testid="status-mode" data-mode={data.mode}>
            <span>AI model mode</span>
            <span className={`${styles.state} ${data.mode === "normal" ? styles.operational : styles.degraded}`}>{MODE[data.mode]}</span>
          </li>
        </ul>
      </section>

      <section className={styles.section} aria-labelledby="workspaces-title">
        <h2 id="workspaces-title">Workspaces</h2>
        <ul className={`${styles.card} ${styles.rows}`}>
          {data.workspaces.map((workspace) => (
            <li key={workspace.id} className={styles.row} data-testid="status-workspace" data-id={workspace.id} data-state={workspace.state}>
              <span>{workspace.name}</span>
              <span className={`${styles.state} ${styles[workspace.state]}`}>{STATE[workspace.state]}</span>
              {workspace.note && <span className={styles.note}>{workspace.note}</span>}
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.section} aria-labelledby="incidents-title">
        <h2 id="incidents-title">Incidents in the last 30 days</h2>
        {data.incidents.length === 0 ? (
          <p className={styles.muted} data-testid="status-no-incidents">
            None.
          </p>
        ) : (
          <ul className={`${styles.card} ${styles.rows}`}>
            {data.incidents.map((incident) => (
              <li key={`${incident.kind}-${incident.start}`} className={styles.row} data-testid="status-incident" data-kind={incident.kind} data-open={incident.end ? "no" : "yes"}>
                <span>{incident.title}</span>
                <span className={styles.muted}>
                  {new Date(incident.start).toLocaleString("en")} – {incident.end ? new Date(incident.end).toLocaleString("en") : "ongoing"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className={styles.muted}>
        Version {data.api.version} · checked {new Date(data.checkedAt).toLocaleString("en")} · refreshes every minute
      </p>
    </>
  );
}
