"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { MeResponse } from "@nythra/shared";
import { apiGet } from "@/lib/api";
import { onAuthChanged } from "@/lib/auth-events";
import styles from "./app.module.css";

/** Sidebar link: who is signed in, or a way to sign in. Shows nothing until it knows. */
export function AccountNav() {
  const [me, setMe] = useState<MeResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      apiGet<MeResponse>("/me").then((result) => {
        if (!cancelled && result.ok) setMe(result.data);
      });
    };
    refresh();
    const stop = onAuthChanged(refresh);
    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  if (!me) return <div className={styles.accountNav} aria-hidden="true" />;
  return (
    <nav className={styles.accountNav} aria-label="Account">
      {me.user ? (
        <>
          {me.user.admin && (
            <Link href="/app/admin" className={styles.adminLink} data-testid="nav-admin">
              Admin
            </Link>
          )}
          <Link href="/app/account" className={styles.accountLink} data-testid="nav-account">
            <span className={styles.accountLabel}>Account</span>
            <span className={styles.accountEmail}>{me.user.email}</span>
          </Link>
        </>
      ) : (
        <Link href="/app/login" className={styles.accountLink} data-testid="nav-sign-in">
          Sign in
        </Link>
      )}
    </nav>
  );
}
