"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { AuthMethodsResponse, MeResponse } from "@nythra/shared";
import { LIMITS } from "@nythra/shared";
import { apiGet, apiPost } from "@/lib/api";
import { notifyAuthChanged } from "@/lib/auth-events";
import { Turnstile } from "@/components/Turnstile";
import styles from "../app.module.css";

const CALLBACK_ERRORS: Record<string, string> = {
  google_unavailable: "Google sign-in is not available right now.",
  google_cancelled: "Google sign-in was cancelled.",
  google_failed: "Google sign-in did not complete. Try again.",
  google_conflict: "This email is already linked to a different Google account.",
  rate_limited: "Too many sign-in attempts from this network. Try again later.",
};

type Loaded = { methods: AuthMethodsResponse; me: MeResponse };
type Step = { kind: "email" } | { kind: "code"; email: string };

export function LoginForm() {
  const params = useSearchParams();
  const router = useRouter();
  const callbackError = CALLBACK_ERRORS[params.get("error") ?? ""] ?? null;

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>({ kind: "email" });
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [widgetKey, setWidgetKey] = useState(0);
  const [widgetDown, setWidgetDown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([apiGet<AuthMethodsResponse>("/auth/methods"), apiGet<MeResponse>("/me")]).then(([methods, me]) => {
      if (cancelled) return;
      if (methods.ok && me.ok) setLoaded({ methods: methods.data, me: me.data });
      else setLoadError(!methods.ok ? methods.error : !me.ok ? me.error : null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const freshWidget = useCallback(() => {
    setToken(null);
    setWidgetKey((key) => key + 1);
  }, []);
  const onWidgetDown = useCallback(() => setWidgetDown(true), []);

  async function sendCode(event: React.FormEvent) {
    event.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    const result = await apiPost("/auth/email/start", { email, turnstileToken: token });
    setBusy(false);
    // A Turnstile token works once, so every attempt needs a new one.
    freshWidget();
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setCode("");
    setStep({ kind: "code", email: email.trim().toLowerCase() });
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    if (step.kind !== "code") return;
    setBusy(true);
    setError(null);
    const result = await apiPost("/auth/email/verify", { email: step.email, code });
    if (!result.ok) {
      setBusy(false);
      setError(result.error);
      return;
    }
    notifyAuthChanged();
    router.push("/app");
  }

  if (loadError) return <p className={styles.formError} role="alert">{loadError}</p>;
  if (!loaded) return <p className={styles.muted}>Loading…</p>;

  if (loaded.me.user) {
    return (
      <section className={styles.card}>
        <p className={styles.cardText}>
          You are signed in as <strong>{loaded.me.user.email}</strong>.
        </p>
        <p className={styles.cardText}>
          <Link className={styles.textLink} href="/app/account">
            Go to your account
          </Link>
        </p>
      </section>
    );
  }

  const { methods } = loaded;
  if (!methods.email && !methods.google) {
    return (
      <p className={styles.formError} role="alert">
        Sign-in is not available right now. Please try again later.
      </p>
    );
  }

  return (
    <section className={styles.card} aria-label="Sign in">
      {callbackError && (
        <p className={styles.formError} role="alert">
          {callbackError}
        </p>
      )}

      {methods.google && (
        <>
          <a className={styles.primaryButton} href="/api/auth/google/start">
            Continue with Google
          </a>
          {methods.email && <p className={styles.divider}>or use your email</p>}
        </>
      )}

      {methods.email && methods.turnstileSiteKey && step.kind === "email" && (
        <form className={styles.form} onSubmit={sendCode}>
          <label className={styles.label} htmlFor="email">
            Email
          </label>
          <input
            id="email"
            className={styles.input}
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          {widgetDown ? (
            <p className={styles.formError} role="alert">
              The human check could not load. Check your connection, or turn off a blocker for this page.
            </p>
          ) : (
            <Turnstile
              siteKey={methods.turnstileSiteKey}
              resetKey={widgetKey}
              onToken={setToken}
              onUnavailable={onWidgetDown}
              className={styles.turnstile}
            />
          )}
          {error && (
            <p className={styles.formError} role="alert">
              {error}
            </p>
          )}
          <button className={styles.primaryButton} type="submit" disabled={busy || !token || !email}>
            {busy ? "Sending…" : "Send me a code"}
          </button>
        </form>
      )}

      {step.kind === "code" && (
        <form className={styles.form} onSubmit={verify}>
          <p className={styles.cardText}>
            We sent a six-digit code to <strong>{step.email}</strong>. It expires in {LIMITS.auth.codeTtlMinutes}{" "}
            minutes.
          </p>
          <label className={styles.label} htmlFor="code">
            Code
          </label>
          <input
            id="code"
            className={`${styles.input} ${styles.codeInput}`}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            autoFocus
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
          />
          {error && (
            <p className={styles.formError} role="alert">
              {error}
            </p>
          )}
          <button className={styles.primaryButton} type="submit" disabled={busy || code.length !== 6}>
            {busy ? "Checking…" : "Sign in"}
          </button>
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              setError(null);
              setStep({ kind: "email" });
            }}
          >
            Use a different email, or send a new code
          </button>
        </form>
      )}
    </section>
  );
}
