"use client";

import { useState } from "react";
import { DELETE_CONFIRMATION, LIMITS } from "@nythra/shared";
import { apiPost } from "@/lib/api";
import styles from "../app.module.css";
import { LinkBrowser } from "./LinkBrowser";
import { MemoryPanel } from "./MemoryPanel";
import { TaskSettings } from "./TaskSettings";

/**
 * Nobody signs in: this browser owns its conversations, tasks, watchers and saved results.
 * Here are its settings and the one button that deletes all of it.
 */
export function BrowserPanel() {
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleted, setDeleted] = useState(false);

  async function deleteEverything(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await apiPost("/browser/delete", { confirm });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setDeleted(true);
    setConfirm("");
  }

  return (
    <>
      <section className={styles.card} aria-labelledby="browser-title">
        <div className={styles.cardHead}>
          <h2 id="browser-title">Your data lives in this browser</h2>
        </div>
        <p className={styles.cardText}>
          Nythra has no sign-up. Your conversations, tasks, watchers, saved results, recipes and remembered notes belong to this browser. They stay while you keep
          using Nythra here, and are deleted automatically after {LIMITS.tasks.inactiveDays} days without a visit. Another browser or device
          starts empty unless you link it below, and clearing this site&apos;s cookies starts over too.
        </p>
      </section>

      <LinkBrowser />

      <MemoryPanel />

      <TaskSettings />

      <section className={`${styles.card} ${styles.dangerCard}`} aria-labelledby="delete-title">
        <div className={styles.cardHead}>
          <h2 id="delete-title">Delete everything from this browser</h2>
        </div>
        {deleted ? (
          <p className={styles.cardText} role="status" data-testid="browser-deleted">
            Everything this browser made has been deleted. From now on it starts fresh.
          </p>
        ) : (
          <>
            <p className={styles.cardText}>
              This permanently deletes every conversation, task, watcher, inbox message, saved result, recipe and remembered note from this browser, and from any
              browser linked to it, turns off its share links and stops anything still running. It cannot be undone.
            </p>
            <form className={styles.form} onSubmit={deleteEverything}>
              <label className={styles.label} htmlFor="confirm-delete">
                Type {DELETE_CONFIRMATION} to confirm
              </label>
              <input id="confirm-delete" className={styles.input} autoComplete="off" spellCheck={false} value={confirm} onChange={(event) => setConfirm(event.target.value)} />
              <button type="submit" className={styles.dangerButton} disabled={busy || confirm !== DELETE_CONFIRMATION}>
                {busy ? "Deleting…" : "Delete everything"}
              </button>
              {error && (
                <p className={styles.formError} role="alert">
                  {error}
                </p>
              )}
            </form>
          </>
        )}
      </section>
    </>
  );
}
