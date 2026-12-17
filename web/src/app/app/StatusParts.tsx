"use client";

import { useState } from "react";
import { useStatus } from "@/lib/status";
import styles from "./app.module.css";

/** Honest service notices: paused by the operator, or running on cheaper/free models. */
export function ServiceBanner() {
  const status = useStatus();
  if (!status) return null;
  if (status.paused) {
    return (
      <p className={styles.banner} role="status" data-testid="banner-paused">
        Nythra is paused by its operator. Anything that uses AI or web search is stopped until it is switched back on.
      </p>
    );
  }
  if (status.mode === "low-power") {
    return (
      <p className={styles.banner} role="status" data-testid="banner-low-power">
        Low-power mode: today&apos;s AI budget is spent, so answers come from a free model until 00:00 UTC. They may be
        slower and less careful.
      </p>
    );
  }
  if (status.mode === "cheaper") {
    return (
      <p className={styles.banner} role="status" data-testid="banner-cheaper">
        Most of today&apos;s AI budget is used, so answers come from a smaller, cheaper model until 00:00 UTC.
      </p>
    );
  }
  return null;
}

/** What is left today, from the server's own counters. */
export function QuotaMeter() {
  const status = useStatus();
  // On a phone the meter folds to one line until it is opened (the toggle is hidden on wide screens).
  const [open, setOpen] = useState(false);
  // Until the first answer, hold the toggle's place on a phone so the page doesn't jump when it arrives.
  if (!status)
    return (
      <div className={`${styles.meter} ${styles.meterPlaceholder}`} aria-hidden="true">
        <span className={styles.meterToggle}>
          Left today <span>▾</span>
        </span>
      </div>
    );
  if (status.quotas.length === 0) return null;
  const reset = new Date(status.resetsAt);
  const time = reset.toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit" });
  return (
    <section className={styles.meter} aria-label="Today's limits" data-testid="quota-meter" data-open={open}>
      <button type="button" className={styles.meterToggle} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        Left today <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      <p className={styles.meterTitle}>Left today</p>
      {status.quotas.map((quota) => (
        <div key={quota.kind} className={styles.meterRow}>
          <span>{quota.label}</span>
          <span data-testid={`quota-${quota.kind}`}>
            {quota.remaining} of {quota.limit}
          </span>
          <span className={styles.meterBar} aria-hidden="true">
            <span style={{ width: `${quota.limit ? (quota.remaining / quota.limit) * 100 : 0}%` }} />
          </span>
        </div>
      ))}
      <p className={styles.meterNote}>Resets at {time} your time (00:00 UTC).</p>
    </section>
  );
}
