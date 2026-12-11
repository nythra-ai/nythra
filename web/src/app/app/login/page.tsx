import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./LoginForm";
import styles from "../app.module.css";

export const metadata: Metadata = {
  title: "Operator sign-in — Nythra",
  alternates: { canonical: "/app/login" },
};

export default function LoginPage() {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Operator sign-in</h1>
      <p className={styles.lead}>
        This page is only for the people who run Nythra. Visitors never need to sign in: everything works without an account.
      </p>
      <Suspense fallback={<p className={styles.muted}>Loading…</p>}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
