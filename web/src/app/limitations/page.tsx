import type { Metadata } from "next";
import { shareMeta } from "@/lib/meta";
import { LIMITS as QUOTAS } from "@nythra/shared";
import { LIMITS } from "@/components/scene/stage";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import styles from "../public.module.css";

export const metadata: Metadata = {
  title: "Limitations · Nythra",
  description: "What Nythra can't do yet, the daily limits of free use, and the limits of each workspace.",
  alternates: { canonical: "/limitations" },
  ...shareMeta("Limitations · Nythra", "What Nythra can't do yet, the daily limits of free use, and the limits of each workspace.", "/limitations"),
};

const MB = Math.round(QUOTAS.maxFileBytes / (1024 * 1024));

/** Honest limits. The first list is the same one the landing page shows. */
export default function LimitationsPage() {
  return (
    <>
      <SiteHeader />
      <main className={styles.page}>
        <h1 className={styles.title}>Limitations</h1>
        <p className={styles.lead}>What Nythra can&apos;t do yet, and the limits that keep it free for everyone.</p>

        <section className={styles.section} aria-labelledby="cant-title">
          <h2 id="cant-title">What Nythra can&apos;t do yet</h2>
          <ul data-testid="limits-list">
            {LIMITS.map((limit) => (
              <li key={limit}>{limit}</li>
            ))}
          </ul>
        </section>

        <section className={styles.section} aria-labelledby="daily-title">
          <h2 id="daily-title">Daily limits (reset at 00:00 UTC)</h2>
          <ul>
            <li>
              No sign-up. Each browser can use, every day: {QUOTAS.user.messagesPerDay} messages, {QUOTAS.user.researchPerDay} research runs,{" "}
              {QUOTAS.user.uploadsPerDay} files, {QUOTAS.user.shieldChecksPerDay} Shield checks, {QUOTAS.user.visibilityChecksPerDay} Visibility Checks,{" "}
              {QUOTAS.user.designReviewsPerDay} Design Reviews, {QUOTAS.user.tasksPerDay} tasks and {QUOTAS.user.marketDataPerDay} Trade Lab price loads from Nythra&apos;s data; {QUOTAS.user.activeWatchers} watchers at a time and{" "}
              {QUOTAS.library.itemsPerBrowser} saved results.
            </li>
            <li>Each network has its own daily ceiling as well, so clearing cookies does not reset the allowance.</li>
            <li>
              Your data belongs to the browser you used, and is deleted after {QUOTAS.tasks.inactiveDays} days without a visit. Another device starts
              empty.
            </li>
            <li>
              Nythra has one AI budget for everyone each day. When most of it is used, a cheaper model answers; when it is used up, a free model answers until
              midnight UTC. The <a href="/status">Status</a> page shows which is in use.
            </li>
          </ul>
        </section>

        <section className={styles.section} aria-labelledby="workspaces-title">
          <h2 id="workspaces-title">Limits of each workspace</h2>
          <ul>
            <li>
              Research Desk reads public pages only, follows robots.txt, and reads a few pages per question. A claim it cannot find in a source is marked
              “Couldn&apos;t confirm”, not dropped.
            </li>
            <li>
              File Lab opens files up to {MB} MB in your browser. Scanned PDFs without a text layer can&apos;t be read. Files are never stored; the Library
              keeps results, not files.
            </li>
            <li>Watchers check daily or weekly. Pages that need a login, or that only show their content after running JavaScript, can&apos;t be watched.</li>
            <li>Shield only reads what any visitor or public record shows. It does not run active tests, scan ports or guess hidden paths.</li>
            <li>
              Design Review judges one screenshot: it can&apos;t see motion, interaction or other screen sizes. Slop Check renders a page without its scripts,
              so pages built by JavaScript look different there.
            </li>
            <li>
              Trade Lab analyses US stocks and is not financial advice. It never places orders, has no live prices or price alerts, does not scan the whole
              market, and tests long trades only. House trade reports can be up to 45 days late, and scanned paper reports can&apos;t be read.
            </li>
            <li>Visibility Check reads one page per check. Speed results come from Google PageSpeed Insights when that service is set up.</li>
            <li>Chat answers from what you give it and from the workspaces; it does not remember other conversations.</li>
          </ul>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
