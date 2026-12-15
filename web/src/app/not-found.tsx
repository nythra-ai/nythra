import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { docsHref } from "@/lib/site";
import styles from "./public.module.css";

export const metadata: Metadata = {
  title: "Page not found · Nythra",
  description: "This page does not exist on nythra.run.",
};

/** The 404 page: says so plainly and points to the places people usually meant. */
export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className={styles.page}>
        <h1 className={styles.title}>Page not found</h1>
        <p className={styles.lead}>There is nothing at this address. It may have moved, or the link has a typo.</p>

        <section className={styles.section} aria-labelledby="not-found-next">
          <h2 id="not-found-next">Where to go instead</h2>
          <ul>
            <li>
              <Link href="/">The home page</Link>
            </li>
            <li>
              <Link href="/features">All eight workspaces</Link>
            </li>
            <li>
              <Link href="/app/chat">Start talking to Nythra</Link>
            </li>
            <li>
              <a href={docsHref()}>The Docs</a>
            </li>
            <li>
              <Link href="/report?kind=broken">Report a broken link</Link>
            </li>
          </ul>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
