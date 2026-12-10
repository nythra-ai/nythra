"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { DELETE_CONFIRMATION } from "@nythra/shared";
import type { Me, MeResponse, SessionInfo, SessionsResponse } from "@nythra/shared";
import { apiGet, apiPost } from "@/lib/api";
import { notifyAuthChanged } from "@/lib/auth-events";
import styles from "../app.module.css";
import { TaskSettings } from "./TaskSettings";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "guest" }
  | { kind: "deleted" }
  | { kind: "ready"; me: Me; sessions: SessionInfo[] };

async function load(): Promise<State> {
  const me = await apiGet<MeResponse>("/me");
  if (!me.ok) return { kind: "error", message: me.error };
  if (!me.data.user) return { kind: "guest" };
  const sessions = await apiGet<SessionsResponse>("/account/sessions");
  if (!sessions.ok) return sessions.status === 401 ? { kind: "guest" } : { kind: "error", message: sessions.error };
  return { kind: "ready", me: me.data.user, sessions: sessions.data.sessions };
}

const dateTime = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat("en", { dateStyle: "long" });

/** "Chrome on macOS" from a user agent string; good enough to recognise your own devices. */
export function describeDevice(userAgent: string | null): string {
  if (!userAgent) return "Unknown device";
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /OPR\//.test(userAgent)
      ? "Opera"
      : /Firefox\//.test(userAgent)
        ? "Firefox"
        : /Chrome\//.test(userAgent)
          ? "Chrome"
          : /Safari\//.test(userAgent)
            ? "Safari"
            : "Browser";
  const os = /iPhone|iPad/.test(userAgent)
    ? "iOS"
    : /Android/.test(userAgent)
      ? "Android"
      : /Mac OS X/.test(userAgent)
        ? "macOS"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Linux/.test(userAgent)
            ? "Linux"
            : "an unknown system";
  return `${browser} on ${os}`;
}

const METHOD_LABEL = { email: "Email code", google: "Google" } as const;

export function AccountPanel() {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [busy, setBusy] = useState<"logout" | "everywhere" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState("");

  useEffect(() => {
    let cancelled = false;
    load().then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const logOut = useCallback(async (everywhere: boolean) => {
    setBusy(everywhere ? "everywhere" : "logout");
    setError(null);
    const result = await apiPost(everywhere ? "/auth/logout-all" : "/auth/logout");
    if (!result.ok) {
      setBusy(null);
      setError(result.error);
      return;
    }
    notifyAuthChanged();
    router.push("/app/login");
  }, [router]);

  async function deleteEverything(event: React.FormEvent) {
    event.preventDefault();
    setBusy("delete");
    setError(null);
    const result = await apiPost("/account/delete", { confirm });
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setState({ kind: "deleted" });
    notifyAuthChanged();
  }

  if (state.kind === "loading") return <p className={styles.muted}>Loading…</p>;
  if (state.kind === "error") {
    return (
      <p className={styles.formError} role="alert">
        {state.message}
      </p>
    );
  }
  if (state.kind === "guest") {
    return (
      <section className={styles.card}>
        <p className={styles.cardText}>You are not signed in.</p>
        <p className={styles.cardText}>
          <Link className={styles.textLink} href="/app/login">
            Sign in
          </Link>
        </p>
      </section>
    );
  }
  if (state.kind === "deleted") {
    return (
      <section className={styles.card} role="status">
        <h2 className={styles.cardTitle}>Your data has been deleted</h2>
        <p className={styles.cardText}>
          Your account, sessions and activity are gone, and every device has been signed out. A confirmation is on its
          way to your inbox.
        </p>
        <p className={styles.cardText}>
          <Link className={styles.textLink} href="/">
            Back to the start
          </Link>
        </p>
      </section>
    );
  }

  const { me, sessions } = state;
  return (
    <>
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}

      <section className={styles.card} aria-labelledby="profile-title">
        <div className={styles.cardHead}>
          <h2 id="profile-title">Profile</h2>
        </div>
        <dl className={styles.rows}>
          <div className={styles.row}>
            <dt>Email</dt>
            <dd data-testid="account-email">{me.email}</dd>
          </div>
          {me.displayName && (
            <div className={styles.row}>
              <dt>Name</dt>
              <dd>{me.displayName}</dd>
            </div>
          )}
          <div className={styles.row}>
            <dt>Sign-in methods</dt>
            <dd data-testid="account-methods">{me.methods.map((method) => METHOD_LABEL[method]).join(", ")}</dd>
          </div>
          <div className={styles.row}>
            <dt>Member since</dt>
            <dd>{dateOnly.format(new Date(me.createdAt))}</dd>
          </div>
        </dl>
      </section>

      <section className={styles.card} aria-labelledby="devices-title">
        <div className={styles.cardHead}>
          <h2 id="devices-title">Signed-in devices</h2>
        </div>
        <ul className={styles.sessionList} data-testid="session-list">
          {sessions.map((session) => (
            <li key={`${session.createdAt}-${session.userAgent ?? ""}`} className={styles.sessionItem}>
              <span className={styles.sessionDevice}>
                {describeDevice(session.userAgent)}
                {session.current && <span className={styles.badge}>This device</span>}
              </span>
              <span className={styles.sessionMeta}>
                Last active {dateTime.format(new Date(session.lastSeenAt))} · signed in{" "}
                {dateTime.format(new Date(session.createdAt))}
              </span>
            </li>
          ))}
        </ul>
        <div className={styles.actions}>
          <button type="button" className={styles.button} disabled={busy !== null} onClick={() => logOut(false)}>
            {busy === "logout" ? "Logging out…" : "Log out"}
          </button>
          <button type="button" className={styles.button} disabled={busy !== null} onClick={() => logOut(true)}>
            {busy === "everywhere" ? "Logging out…" : "Log out everywhere"}
          </button>
        </div>
      </section>

      <TaskSettings />

      <section className={`${styles.card} ${styles.dangerCard}`} aria-labelledby="delete-title">
        <div className={styles.cardHead}>
          <h2 id="delete-title">Delete all my data</h2>
        </div>
        <p className={styles.cardText}>
          This permanently deletes your account and everything Nythra stores for it, and signs out every device. It
          cannot be undone. We will send a confirmation to {me.email}.
        </p>
        <form className={styles.form} onSubmit={deleteEverything}>
          <label className={styles.label} htmlFor="confirm-delete">
            Type {DELETE_CONFIRMATION} to confirm
          </label>
          <input
            id="confirm-delete"
            className={styles.input}
            autoComplete="off"
            spellCheck={false}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
          <button
            type="submit"
            className={styles.dangerButton}
            disabled={busy !== null || confirm !== DELETE_CONFIRMATION}
          >
            {busy === "delete" ? "Deleting…" : "Delete all my data"}
          </button>
        </form>
      </section>
    </>
  );
}
