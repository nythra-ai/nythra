import type { Metadata } from "next";
import { SystemStatus } from "./SystemStatus";
import styles from "./app.module.css";

export const metadata: Metadata = {
  title: "Nythra — status",
};

export default function AppHome() {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Nythra is being built</h1>
      <p className={styles.lead}>
        Workspaces will appear here as each one starts working. Until then, this page shows the live state of the
        system behind them.
      </p>
      <SystemStatus />
    </div>
  );
}
