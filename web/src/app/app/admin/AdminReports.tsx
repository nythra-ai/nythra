"use client";

import { useCallback, useEffect, useState } from "react";
import { REPORT_KINDS } from "@nythra/shared";
import type { AdminReport } from "@nythra/shared";
import { apiGet, apiPost } from "@/lib/api";
import styles from "../app.module.css";

/** Reports sent through "Report a problem", newest open ones first. */
export function AdminReports() {
  const [reports, setReports] = useState<AdminReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await apiGet<{ reports: AdminReport[] }>("/admin/reports");
    if (result.ok) setReports(result.data.reports);
    else setError(result.error);
  }, []);

  useEffect(() => {
    // Loading data from the API on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function handled(id: string) {
    const result = await apiPost(`/admin/reports/${id}/handled`);
    if (!result.ok) setError(result.error);
    await load();
  }

  const open = reports?.filter((report) => !report.handledAt).length ?? 0;
  return (
    <section className={styles.card} aria-labelledby="reports-title">
      <div className={styles.cardHead}>
        <h2 id="reports-title">Reports</h2>
        <span className={styles.muted} data-testid="reports-open">
          {open} open
        </span>
      </div>
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}
      {reports?.length === 0 && <p className={styles.cardText}>No reports yet.</p>}
      <ul className={styles.sessionList}>
        {reports?.map((report) => (
          <li key={report.id} className={styles.sessionItem} data-testid="admin-report" data-handled={report.handledAt ? "yes" : "no"}>
            <div>
              <p className={styles.sessionDevice}>
                {REPORT_KINDS[report.kind]} · {new Date(report.createdAt).toLocaleString("en")}
              </p>
              <p className={styles.cardText} style={{ whiteSpace: "pre-wrap" }}>
                {report.details}
              </p>
              {report.url && (
                <p className={styles.sessionMeta}>
                  Link:{" "}
                  <a className={styles.textLink} href={report.url} target="_blank" rel="noopener noreferrer nofollow">
                    {report.url}
                  </a>
                </p>
              )}
              {report.contact && <p className={styles.sessionMeta}>Contact: {report.contact}</p>}
              {report.handledAt && <p className={styles.sessionMeta}>Handled {new Date(report.handledAt).toLocaleString("en")}</p>}
            </div>
            {!report.handledAt && (
              <button type="button" className={styles.button} onClick={() => handled(report.id)}>
                Mark handled
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
