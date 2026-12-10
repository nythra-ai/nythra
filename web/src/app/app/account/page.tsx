import type { Metadata } from "next";
import { AccountPanel } from "./AccountPanel";
import styles from "../app.module.css";

export const metadata: Metadata = {
  title: "Account — Nythra",
  alternates: { canonical: "/app/account" },
};

export default function AccountPage() {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Your account</h1>
      <AccountPanel />
    </div>
  );
}
