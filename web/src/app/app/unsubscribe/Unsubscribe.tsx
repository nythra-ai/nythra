"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { apiSend } from "@/lib/api";
import styles from "../watchers/watchers.module.css";

/** From the link in a watcher's email: one click stops that watcher's emails. No sign-in needed. */
export function Unsubscribe() {
  const params = useSearchParams();
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const id = params.get("w") ?? "";
  const token = params.get("t") ?? "";

  async function stop() {
    setBusy(true);
    const result = await apiSend<{ name: string }>("POST", "/watchers/unsubscribe", { id, token });
    setBusy(false);
    setState(result.ok ? { ok: true, text: `Done. “${result.data.name}” will not email you any more. Changes still appear in your inbox.` } : { ok: false, text: result.error });
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Stop watcher emails</h1>
      {state ? (
        <p className={state.ok ? styles.panel : styles.error} role={state.ok ? "status" : "alert"} data-testid="unsubscribe-result">
          {state.text}
        </p>
      ) : (
        <div className={styles.panel}>
          <p>Stop emails from this watcher? It keeps checking, and its changes still appear in your inbox.</p>
          <div className={styles.actions}>
            <button type="button" className={styles.primaryButton} disabled={busy || !id || !token} onClick={stop}>
              {busy ? "Stopping…" : "Stop these emails"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
