import type { Metadata } from "next";
import { AccountPanel } from "./AccountPanel";
import { BrowserPanel } from "./BrowserPanel";
import styles from "../app.module.css";

export const metadata: Metadata = {
  title: "This browser — Nythra",
  alternates: { canonical: "/app/account" },
};

export default function AccountPage() {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>This browser</h1>
      <BrowserPanel />
      <AccountPanel />
    </div>
  );
}
