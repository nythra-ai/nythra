import type { Metadata } from "next";
import { shareMeta } from "@/lib/meta";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { X_HANDLE, X_URL } from "@/lib/site";
import styles from "../public.module.css";

export const metadata: Metadata = {
  title: "$NYTHRA · Nythra",
  description: "$NYTHRA is coming soon. There is no Nythra token yet; the official contract address will be posted here and on X.",
  alternates: { canonical: "/token" },
  ...shareMeta("$NYTHRA · Nythra", "$NYTHRA is coming soon. There is no Nythra token yet; the official contract address will be posted here and on X.", "/token"),
};

/** The token page before launch: says plainly that no token exists yet, so a fake one is easy to spot. */
export default function TokenPage() {
  return (
    <>
      <SiteHeader />
      <main className={styles.page}>
        <h1 className={styles.title}>$NYTHRA</h1>
        <p className={styles.lead}>Coming soon.</p>

        <section className={styles.section} aria-labelledby="token-now">
          <h2 id="token-now">There is no Nythra token yet</h2>
          <ul>
            <li>
              When it launches, the one official contract address will be posted on this page and on <a href={X_URL}>{X_HANDLE}</a>, at the same time.
            </li>
            <li>Until then, any $NYTHRA you see is not ours.</li>
            <li>Nythra will never ask for your seed phrase or private key, and never sends you a token to claim.</li>
          </ul>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
