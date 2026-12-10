import type { Metadata } from "next";
import { AdminPanel } from "./AdminPanel";
import styles from "../app.module.css";

export const metadata: Metadata = {
  title: "Admin — Nythra",
  alternates: { canonical: "/app/admin" },
};

export default function AdminPage() {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Admin</h1>
      <AdminPanel />
    </div>
  );
}
