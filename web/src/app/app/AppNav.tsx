"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import styles from "./app.module.css";

const LINKS = [
  ["/app/chat", "Chat", "nav-chat"],
  ["/app/research", "Research Desk", "nav-research"],
  ["/app/files", "File Lab", "nav-files"],
  ["/app/shield", "Shield", "nav-shield"],
  ["/app/quantum", "Quantum Readiness", "nav-quantum"],
  ["/app/trade", "Trade Lab", "nav-trade"],
  ["/app/visibility", "Visibility Check", "nav-visibility"],
  ["/app/studio", "Studio", "nav-studio"],
  ["/app/library", "Library", "nav-library"],
  ["/app/recipes", "Recipes", "nav-recipes"],
  ["/app/watchers", "Watchers", "nav-watchers"],
  ["/app/inbox", "Inbox", "nav-inbox"],
  ["/app/tasks", "Tasks", "nav-tasks"],
] as const;

/**
 * The workspace links. On a desktop they are a column in the sidebar; on a phone one row that
 * scrolls sideways, with the current page scrolled into view, so the workspace itself starts on
 * the first screen instead of below a long list.
 */
export function AppNav() {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);

  useEffect(() => {
    const list = nav.current;
    const current = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !current || list.scrollWidth <= list.clientWidth) return;
    // Only the row scrolls (scrollIntoView could also move the page).
    list.scrollLeft = current.offsetLeft - (list.clientWidth - current.offsetWidth) / 2;
  }, [pathname]);

  return (
    <nav ref={nav} className={styles.nav} aria-label="App">
      {LINKS.map(([href, label, testId]) => (
        <Link
          key={href}
          href={href}
          className={styles.navLink}
          data-testid={testId}
          aria-current={pathname === href || pathname.startsWith(`${href}/`) ? "page" : undefined}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
