import Link from "next/link";
import { WORKSPACES } from "./scene/stage";
import styles from "./SiteFooter.module.css";

/** Links at the foot of public pages. */
export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.columns}>
        <nav aria-label="All workspaces">
          <p className={styles.title}>Workspaces</p>
          <ul>
            {WORKSPACES.map((ws) => (
              <li key={ws.slug}>
                <Link href={`/features/${ws.slug}`}>{ws.name}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Help">
          <p className={styles.title}>Help</p>
          <ul>
            <li>
              <Link href="/docs">Docs</Link>
            </li>
            <li>
              <Link href="/limitations">Limitations</Link>
            </li>
            <li>
              <Link href="/status">Status</Link>
            </li>
            <li>
              <Link href="/bot">NythraBot</Link>
            </li>
          </ul>
        </nav>
        <div>
          <p className={styles.title}>Nythra</p>
          <p className={styles.note}>An AI agent that does the work. Free to use, within a daily limit.</p>
          <Link href="/app/chat" className={styles.cta}>
            Open app
          </Link>
        </div>
      </div>
    </footer>
  );
}
