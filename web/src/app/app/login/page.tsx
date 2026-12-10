import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./LoginForm";
import styles from "../app.module.css";

export const metadata: Metadata = {
  title: "Sign in — Nythra",
  alternates: { canonical: "/app/login" },
};

export default function LoginPage() {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Sign in</h1>
      <p className={styles.lead}>
        No password to remember. If you are new, signing in creates your account.
      </p>
      <Suspense fallback={<p className={styles.muted}>Loading…</p>}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
