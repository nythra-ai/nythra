import Link from "next/link";
import { docsHref, fromDocs, SOURCE_URL } from "@/lib/site";
import { NythraMark } from "./NythraMark";
import { WORKSPACES } from "./scene/stage";
import styles from "./SiteFooter.module.css";

/**
 * The foot of every public page (and of the landing, under its last scene): Product, Resources and Legal.
 * Every link goes to a page that exists, plus the public source code on GitHub (no social links until real accounts exist).
 * onDocs: on the Docs, which may be on a host of their own, so links to the rest of the site are absolute.
 */
export function SiteFooter({ variant = "page", onDocs = false }: { variant?: "landing" | "page"; onDocs?: boolean }) {
  const onLanding = variant === "landing";
  const columns: { title: string; links: { label: string; href: string; hash?: boolean }[] }[] = [
    {
      title: "Product",
      links: [
        { label: "Open the app", href: "/app/chat" },
        ...WORKSPACES.map((ws) => ({ label: ws.name, href: `/features/${ws.slug}` })),
        { label: "Library", href: "/app/library" },
      ],
    },
    {
      title: "Resources",
      links: [
        { label: "Docs", href: docsHref() },
        { label: "How it works", href: onLanding ? "#how-it-works" : "/#how-it-works", hash: true },
        { label: "Limitations", href: "/limitations" },
        { label: "Status", href: "/status" },
        { label: "NythraBot", href: "/bot" },
        { label: "llms.txt", href: "/llms.txt", hash: true },
        { label: "GitHub", href: SOURCE_URL, hash: true },
      ],
    },
    {
      title: "Legal",
      links: [
        { label: "Privacy", href: "/privacy" },
        { label: "Terms", href: "/terms" },
        { label: "Report a problem", href: "/report" },
      ],
    },
  ];

  const site = (href: string) => (onDocs && href.startsWith("/") ? fromDocs(href) : href);

  return (
    <footer className={onLanding ? styles.landing : styles.footer} data-testid="site-footer">
      <div className={styles.columns}>
        {columns.map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <p className={styles.title}>{column.title}</p>
            <ul>
              {column.links.map((link) => (
                <li key={link.label}>
                  {/* Plain anchors for in-page and non-page targets; Next links for pages. */}
                  {link.hash ? (
                    <a href={site(link.href)} className={styles.link}>
                      {link.label}
                    </a>
                  ) : (
                    <Link href={site(link.href)} className={styles.link}>
                      {link.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className={styles.bottom}>
        <span className={styles.brand}>
          <NythraMark id={`footer-mark-${variant}`} className={styles.mark} />
          Nythra
        </span>
        <span className={styles.note}>Eight workspaces. One agent. Real work. No sign-up, free within a daily limit.</span>
      </div>
    </footer>
  );
}
