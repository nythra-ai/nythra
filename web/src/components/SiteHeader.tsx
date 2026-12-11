import Link from "next/link";
import { NythraMark } from "./NythraMark";
import styles from "./SiteHeader.module.css";

/**
 * The site header: the Nythra mark and name on the left (home), Features, Docs and Open app on the right.
 * "overlay" floats over the landing's 3D scene; "page" sits at the top of ordinary pages.
 */
export function SiteHeader({ variant = "page" }: { variant?: "overlay" | "page" }) {
  return (
    <header className={variant === "overlay" ? styles.overlay : styles.page}>
      <Link href="/" className={styles.brand} aria-label="Nythra home">
        <NythraMark id={`header-mark-${variant}`} className={styles.mark} />
        <span>Nythra</span>
      </Link>
      <nav className={styles.nav} aria-label="Main">
        {/* On the landing the in-page anchor glides through the scenes (SmoothScroll); elsewhere it goes home first. */}
        <a href={variant === "overlay" ? "#features" : "/#features"} className={styles.link}>
          Features
        </a>
        <Link href="/docs" className={styles.link}>
          Docs
        </Link>
        <Link href="/app/chat" className={styles.cta}>
          Open app
        </Link>
      </nav>
    </header>
  );
}
