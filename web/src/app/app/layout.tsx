import type { Metadata } from "next";
import Link from "next/link";
import { NythraMark } from "@/components/NythraMark";
import { AccountNav } from "./AccountNav";
import { QuotaMeter, ServiceBanner } from "./StatusParts";
import { TaskNotifier } from "./TaskNotifier";
import styles from "./app.module.css";

export const metadata: Metadata = {
  title: "Nythra",
  alternates: { canonical: "/app" },
  // The app is for signed-in work, not for search results.
  robots: { index: false, follow: false },
};

export default function AppLayout({ children }: LayoutProps<"/app">) {
  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <Link href="/" className={styles.brand}>
          <NythraMark id="app-mark" className={styles.brandMark} />
          <span>Nythra</span>
        </Link>
        <nav className={styles.nav} aria-label="App">
          <Link href="/app/chat" className={styles.navLink} data-testid="nav-chat">
            Chat
          </Link>
          <Link href="/app/research" className={styles.navLink} data-testid="nav-research">
            Research Desk
          </Link>
          <Link href="/app/files" className={styles.navLink} data-testid="nav-files">
            File Lab
          </Link>
          <Link href="/app/shield" className={styles.navLink} data-testid="nav-shield">
            Shield
          </Link>
          <Link href="/app/quantum" className={styles.navLink} data-testid="nav-quantum">
            Quantum Readiness
          </Link>
          <Link href="/app/trade" className={styles.navLink} data-testid="nav-trade">
            Trade Lab
          </Link>
          <Link href="/app/visibility" className={styles.navLink} data-testid="nav-visibility">
            Visibility Check
          </Link>
          <Link href="/app/studio" className={styles.navLink} data-testid="nav-studio">
            Studio
          </Link>
          <Link href="/app/library" className={styles.navLink} data-testid="nav-library">
            Library
          </Link>
          <Link href="/app/watchers" className={styles.navLink} data-testid="nav-watchers">
            Watchers
          </Link>
          <Link href="/app/inbox" className={styles.navLink} data-testid="nav-inbox">
            Inbox
          </Link>
          <Link href="/app/tasks" className={styles.navLink} data-testid="nav-tasks">
            Tasks
          </Link>
        </nav>
        {/* Workspaces are listed here once each one works end to end. */}
        <QuotaMeter />
        <AccountNav />
        <TaskNotifier />
      </aside>
      <main className={styles.main}>
        <ServiceBanner />
        {children}
      </main>
    </div>
  );
}
