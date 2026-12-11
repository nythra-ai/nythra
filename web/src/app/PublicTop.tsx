import Link from "next/link";
import styles from "./public.module.css";

/** The small header on public pages (Status, Limitations). */
export function PublicTop() {
  return (
    <nav className={styles.top} aria-label="Site">
      <Link href="/" className={styles.brand}>
        Nythra
      </Link>
      <Link href="/app/chat">Open the app</Link>
      <Link href="/status">Status</Link>
      <Link href="/limitations">Limitations</Link>
    </nav>
  );
}
