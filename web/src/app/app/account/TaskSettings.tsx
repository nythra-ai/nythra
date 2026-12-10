"use client";

import { useEffect, useState } from "react";
import type { TaskPrefs } from "@nythra/shared";
import { apiGet, apiSend } from "@/lib/api";
import { sitesFromText } from "@/lib/tasks";
import styles from "../app.module.css";

/** Defaults for new tasks: permissions, plans for small tasks, and task emails. */
export function TaskSettings() {
  const [prefs, setPrefs] = useState<TaskPrefs | null>(null);
  const [allowed, setAllowed] = useState("");
  const [blocked, setBlocked] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet<{ prefs: TaskPrefs }>("/tasks/prefs").then((result) => {
      if (!result.ok) return;
      setPrefs(result.data.prefs);
      setAllowed(result.data.prefs.permissions.allowedSites.join(", "));
      setBlocked(result.data.prefs.permissions.blockedSites.join(", "));
    });
  }, []);

  if (!prefs) return null;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!prefs) return;
    setBusy(true);
    setMessage(null);
    const body: TaskPrefs = {
      ...prefs,
      permissions: { ...prefs.permissions, allowedSites: sitesFromText(allowed), blockedSites: sitesFromText(blocked) },
    };
    const result = await apiSend<{ prefs: TaskPrefs }>("PUT", "/tasks/prefs", body);
    setBusy(false);
    if (!result.ok) {
      setMessage({ ok: false, text: result.error });
      return;
    }
    setPrefs(result.data.prefs);
    setMessage({ ok: true, text: "Saved. New tasks will use these settings." });
  }

  return (
    <section className={styles.card} aria-labelledby="task-settings-title">
      <div className={styles.cardHead}>
        <h2 id="task-settings-title">Task settings</h2>
      </div>
      <form className={styles.form} onSubmit={save}>
        <label className={styles.checkRow}>
          <input
            type="checkbox"
            checked={prefs.planSmallTasks}
            onChange={(event) => setPrefs({ ...prefs, planSmallTasks: event.target.checked })}
          />
          Show me the plan before small tasks too (big tasks always wait for your approval)
        </label>
        <label className={styles.checkRow}>
          <input
            type="checkbox"
            checked={prefs.emailTaskUpdates}
            onChange={(event) => setPrefs({ ...prefs, emailTaskUpdates: event.target.checked })}
          />
          Email me when a task finishes or stops
        </label>
        <label className={styles.checkRow}>
          <input
            type="checkbox"
            checked={prefs.permissions.onlyMyFiles}
            onChange={(event) => setPrefs({ ...prefs, permissions: { ...prefs.permissions, onlyMyFiles: event.target.checked } })}
          />
          Only use my own material by default (no websites)
        </label>
        <label className={styles.label} htmlFor="default-allowed">
          Only these sites by default (empty: any site)
        </label>
        <input id="default-allowed" className={styles.input} value={allowed} placeholder="example.com" onChange={(event) => setAllowed(event.target.value)} />
        <label className={styles.label} htmlFor="default-blocked">
          Never these sites
        </label>
        <input id="default-blocked" className={styles.input} value={blocked} placeholder="example.net" onChange={(event) => setBlocked(event.target.value)} />
        <button type="submit" className={styles.button} disabled={busy}>
          {busy ? "Saving…" : "Save task settings"}
        </button>
        {message && (
          <p className={message.ok ? styles.good : styles.formError} role={message.ok ? "status" : "alert"}>
            {message.text}
          </p>
        )}
      </form>
    </section>
  );
}
