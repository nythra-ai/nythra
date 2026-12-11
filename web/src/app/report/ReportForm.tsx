"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { REPORT_KINDS, REPORT_LIMITS } from "@nythra/shared";
import type { ReportKind } from "@nythra/shared";
import { apiSend } from "@/lib/api";
import styles from "./report.module.css";

/** Sends a report to the people who run Nythra. A shared page's "Report this page" link fills in the kind and the address. */
export function ReportForm() {
  const params = useSearchParams();
  const initialKind = params.get("kind");
  const [kind, setKind] = useState<ReportKind | "">(initialKind && Object.hasOwn(REPORT_KINDS, initialKind) ? (initialKind as ReportKind) : "");
  const [url, setUrl] = useState(params.get("url") ?? "");
  const [details, setDetails] = useState("");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await apiSend<{ id: string }>("POST", "/reports", { kind, url, details, contact });
    setBusy(false);
    if (result.ok) setSent(result.data.id);
    else setError(result.error);
  }

  if (sent)
    return (
      <p className={styles.sent} role="status" data-testid="report-sent">
        Thank you. Your report ({sent}) has reached the people who run Nythra.
      </p>
    );

  return (
    <form className={styles.form} onSubmit={send} aria-label="Report a problem">
      <label className={styles.label} htmlFor="report-kind">
        What are you reporting?
      </label>
      <select id="report-kind" className={styles.input} value={kind} onChange={(event) => setKind(event.target.value as ReportKind)} required>
        <option value="" disabled>
          Choose one
        </option>
        {(Object.keys(REPORT_KINDS) as ReportKind[]).map((id) => (
          <option key={id} value={id}>
            {REPORT_KINDS[id]}
          </option>
        ))}
      </select>
      <label className={styles.label} htmlFor="report-url">
        Link (optional)
      </label>
      <input id="report-url" className={styles.input} type="url" value={url} maxLength={REPORT_LIMITS.urlMax} placeholder="https://" onChange={(event) => setUrl(event.target.value)} />
      <label className={styles.label} htmlFor="report-details">
        What happened?
      </label>
      <textarea
        id="report-details"
        className={styles.textarea}
        rows={7}
        value={details}
        minLength={REPORT_LIMITS.detailsMin}
        maxLength={REPORT_LIMITS.detailsMax}
        onChange={(event) => setDetails(event.target.value)}
        required
      />
      <label className={styles.label} htmlFor="report-contact">
        How can we reach you? (optional)
      </label>
      <input id="report-contact" className={styles.input} value={contact} maxLength={REPORT_LIMITS.contactMax} placeholder="An email address, if you want an answer" onChange={(event) => setContact(event.target.value)} />
      <p className={styles.note}>
        Only the people who run Nythra see reports. A report belongs to this browser and is deleted with the rest of its data.
      </p>
      <button type="submit" className={styles.button} disabled={busy || !kind || details.trim().length < REPORT_LIMITS.detailsMin}>
        {busy ? "Sending…" : "Send report"}
      </button>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
