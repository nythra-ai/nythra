import Link from "next/link";
import { docsHref, fromDocs, SOURCE_URL, X_URL } from "@/lib/site";
import { NythraMark } from "./NythraMark";
import { WORKSPACES } from "./scene/stage";
import styles from "./SiteFooter.module.css";

/** Brand marks for the two outside links, drawn in the link's own colour (24×24 paths). */
const ICONS = {
  github:
    "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12",
  x: "M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z",
} as const;

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={ICONS[name]} fill="currentColor" />
    </svg>
  );
}

/**
 * The foot of every public page (and of the landing, under its last scene): Product, Resources and Legal.
 * Every link goes to a page that exists, plus the public source code on GitHub and the official X account.
 * onDocs: on the Docs, which may be on a host of their own, so links to the rest of the site are absolute.
 */
export function SiteFooter({ variant = "page", onDocs = false }: { variant?: "landing" | "page"; onDocs?: boolean }) {
  const onLanding = variant === "landing";
  const columns: { title: string; links: { label: string; href: string; hash?: boolean; icon?: keyof typeof ICONS }[] }[] = [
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
        { label: "GitHub", href: SOURCE_URL, hash: true, icon: "github" },
        { label: "X", href: X_URL, hash: true, icon: "x" },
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
                      {link.icon ? <Icon name={link.icon} /> : null}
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
