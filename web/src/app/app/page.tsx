import type { Metadata } from "next";
import Link from "next/link";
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
        Chat, Research Desk, File Lab, Watchers, Shield and Visibility Check work today. Studio will appear here when it works; this page
        also shows the live state of the system behind them.
      </p>
      <p className={styles.lead}>
        <Link className={styles.primaryButton} href="/app/chat">
          Start a conversation
        </Link>
      </p>
      <SystemStatus />
    </div>
  );
}
