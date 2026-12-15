"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { docsHref, fromDocs } from "@/lib/site";
import { NythraMark } from "./NythraMark";
import styles from "./SiteHeader.module.css";

const LINKS = [
  { label: "Features", hash: "#features" },
  { label: "How it works", hash: "#how-it-works" },
  { label: "Privacy", hash: "#privacy" },
  { label: "Docs", href: "docs" },
  { label: "Status", href: "/status" },
  { label: "Limits", href: "/limitations" },
  { label: "$NYTHRA", href: "/token" },
] as const;

/**
 * The site header: a round Nythra mark on the left (home), the page links in one pill in the middle,
 * and Open app on the right. On narrow screens the links fold into a menu.
 * "overlay" floats over the landing's 3D scene (in-page links glide through the scenes);
 * "page" sits at the top of ordinary pages (section links go back to the landing).
 * onDocs: on the Docs, which may be on a host of their own, so links to the rest of the site are absolute.
 */
export function SiteHeader({ variant = "page", onDocs = false }: { variant?: "overlay" | "page"; onDocs?: boolean }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  const site = (path: string) => (onDocs ? fromDocs(path) : path);
  const href = (link: (typeof LINKS)[number]) => {
    if ("hash" in link) return variant === "overlay" ? link.hash : site(`/${link.hash}`);
    return link.href === "docs" ? docsHref() : site(link.href);
  };
  const items = LINKS.map((link) =>
    "hash" in link ? (
      <a key={link.label} href={href(link)} className={styles.link} onClick={() => setOpen(false)}>
        {link.label}
      </a>
    ) : (
      <Link key={link.label} href={href(link)} className={styles.link} onClick={() => setOpen(false)}>
        {link.label}
      </Link>
    ),
  );

  return (
    <header className={variant === "overlay" ? styles.overlay : styles.page}>
      <Link href={site("/")} className={styles.home} aria-label="Nythra home">
        <span className={styles.brand}>
          <NythraMark id={`header-mark-${variant}`} className={styles.mark} />
        </span>
        <span className={styles.wordmark} aria-hidden="true">
          Nythra
        </span>
      </Link>
      <nav className={styles.nav} aria-label="Main">
        {items}
      </nav>
      <div className={styles.end}>
        <button
          type="button"
          className={styles.menuButton}
          aria-expanded={open}
          aria-controls={`site-menu-${variant}`}
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen(!open)}
        >
          <span className={open ? styles.menuIconOpen : styles.menuIcon} aria-hidden="true" />
        </button>
        <Link href={site("/app/chat")} className={styles.cta}>
          Open app <span aria-hidden="true">↗</span>
        </Link>
      </div>
      {open && (
        <nav id={`site-menu-${variant}`} className={styles.sheet} aria-label="Menu">
          {items}
        </nav>
      )}
    </header>
  );
}
