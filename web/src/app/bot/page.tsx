import type { Metadata } from "next";
import { shareMeta } from "@/lib/meta";
import Link from "next/link";
import styles from "../app/app.module.css";

export const metadata: Metadata = {
  title: "NythraBot · Nythra",
  description: "What NythraBot is, why it visits your site, and how to control it with robots.txt.",
  alternates: { canonical: "/bot" },
  ...shareMeta("NythraBot · Nythra", "What NythraBot is, why it visits your site, and how to control it with robots.txt.", "/bot"),
};

/** Explains the crawler named in Nythra's User-Agent ("NythraBot/1.0 (+…/bot)"). */
export default function BotPage() {
  return (
    <main className={styles.page} style={{ margin: "0 auto", padding: "64px 24px" }}>
      <h1 className={styles.title}>NythraBot</h1>
      <p className={styles.lead}>
        NythraBot reads web pages when a person using <Link href="/">Nythra</Link> asks it to: for a research report with sources, a watcher
        that checks a page for changes, a passive security check, or a check of how visible a page is to search engines and AI crawlers.
      </p>
      <div className={styles.lead}>
        <p>It identifies itself honestly. Its User-Agent starts with “NythraBot/1.0” and links to this page.</p>
        <p>It follows robots.txt. To keep it out, add to your robots.txt:</p>
        <pre>{"User-agent: NythraBot\nDisallow: /"}</pre>
        <p>It is polite: at most one request per second to a site, one page per check, and only what a person asked for.</p>
        <p>It only reads. It does not log in, submit forms, guess hidden paths or test for vulnerabilities.</p>
        <p>
          For Trade Lab it also reads public records a person asks for: company filings from SEC EDGAR and members&apos; reports from the House
          Clerk&apos;s disclosure files, within those services&apos; published rate limits.
        </p>
      </div>
    </main>
  );
}
