"use client";

import { useEffect, useState } from "react";
import { LIMITS } from "@nythra/shared";
import { apiPost } from "@/lib/api";
import styles from "../app.module.css";

/**
 * Use Nythra on another browser or device: this browser shows a one-time code; the other browser
 * enters it and from then on both share the same data. No account is involved.
 */
export function LinkBrowser() {
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState<"make" | "use" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);

  useEffect(() => {
    if (!code) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [code]);

  const left = code ? Math.max(0, Math.round((code.expiresAt - now) / 1000)) : 0;

  async function makeCode() {
    setBusy("make");
    setError(null);
    const result = await apiPost<{ code: string; expiresAt: string }>("/browser/link", {});
    setBusy(null);
    if (!result.ok) return setError(result.error);
    setCode({ code: result.data.code, expiresAt: Date.parse(result.data.expiresAt) });
    setNow(Date.now());
  }

  async function useCode(event: React.FormEvent) {
    event.preventDefault();
    setBusy("use");
    setError(null);
    const result = await apiPost("/browser/link/accept", { code: typed });
    setBusy(null);
    if (!result.ok) return setError(result.error);
    setLinked(true);
    setTyped("");
  }

  return (
    <section className={styles.card} aria-labelledby="link-title">
      <div className={styles.cardHead}>
        <h2 id="link-title">Use Nythra on another browser</h2>
      </div>
      <p className={styles.cardText}>
        Link two browsers, say your laptop and your phone, and both see the same conversations, results, watchers and inbox, and share one
        set of daily limits. Make a code here and enter it on the other browser within {LIMITS.browserLinks.codeMinutes} minutes. Anything the
        other browser already had is kept and joins in.
      </p>
      {linked ? (
        <p className={styles.cardText} role="status" data-testid="browser-linked">
          Linked. This browser now shares its data with the other one. Reload any open Nythra tabs to see it.
        </p>
      ) : (
        <>
          <div className={styles.form}>
            <button type="button" className={styles.button} onClick={makeCode} disabled={busy !== null}>
              {busy === "make" ? "Making a code…" : code ? "Make a new code" : "Get a link code"}
            </button>
            {code && left > 0 && (
              <p className={styles.cardText} data-testid="link-code">
                Code: <strong>{code.code}</strong> · valid for {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}. Anyone who enters
                it sees everything this browser has, so only enter it on a browser you own.
              </p>
            )}
            {code && left === 0 && <p className={styles.cardText}>That code has expired. Make a new one.</p>}
          </div>
          <form className={styles.form} onSubmit={useCode}>
            <label className={styles.label} htmlFor="link-code-input">
              Have a code from another browser?
            </label>
            <input
              id="link-code-input"
              className={styles.input}
              autoComplete="off"
              spellCheck={false}
              placeholder="ABCD-2345"
              value={typed}
              maxLength={12}
              onChange={(event) => setTyped(event.target.value)}
            />
            <button type="submit" className={styles.primaryButton} disabled={busy !== null || typed.replace(/[\s-]/g, "").length !== 8}>
              {busy === "use" ? "Linking…" : "Link this browser"}
            </button>
          </form>
        </>
      )}
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
