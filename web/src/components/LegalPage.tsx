import type { ReactNode } from "react";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";
import styles from "./LegalPage.module.css";

/** Layout for Privacy and Terms: header, a readable column, the date it was last changed, footer. */
export function LegalPage({ title, updated, intro, children }: { title: string; updated: string; intro: string; children: ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className={styles.page}>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.updated}>Last updated {updated}</p>
        <p className={styles.intro}>{intro}</p>
        <div className={styles.body}>{children}</div>
      </main>
      <SiteFooter />
    </>
  );
}
