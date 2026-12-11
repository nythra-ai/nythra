"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ResearchReport } from "@nythra/shared";
import { SaveToLibrary } from "@/components/SaveToLibrary";
import { openChatWithContext } from "@/lib/chat-context";
import { download, fileName, reportToDocx, reportToMarkdown, reportToPdf } from "@/lib/report-export";
import styles from "./tasks.module.css";

/** A research report: claims with citations and Verified / Couldn't confirm marks, sources, exports. */
export function ResearchReportView({ report, taskId }: { report: ResearchReport; taskId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function exportAs(kind: "md" | "pdf" | "docx") {
    setBusy(kind);
    setError(null);
    try {
      const blob =
        kind === "md"
          ? new Blob([reportToMarkdown(report)], { type: "text/markdown;charset=utf-8" })
          : kind === "pdf"
            ? await reportToPdf(report)
            : await reportToDocx(report);
      download(blob, fileName(report, kind));
    } catch {
      setError("The file could not be made. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  function askAbout() {
    const claims = report.sections.flatMap((section) =>
      section.claims.map((claim) => `${claim.verified ? "Verified" : "Couldn't confirm"}: ${claim.text}${claim.sources.map((id) => ` [${id}]`).join("")}`),
    );
    const sources = report.sources.map((source) => `[${source.id}] ${source.title} — ${source.url}`);
    openChatWithContext(
      {
        workspace: "research",
        context: {
          title: report.title,
          items: [
            { label: "Question", body: report.question },
            { label: "Summary", body: report.summary || "(none)" },
            { label: "Claims", body: claims.join("\n").slice(0, 6000) },
            { label: "Sources", body: sources.join("\n").slice(0, 2500) },
          ],
        },
        prompt: "About this report: ",
      },
      router.push,
    );
  }

  return (
    <section className={styles.result} aria-label="Research report" data-testid="research-report">
      <h2 className={styles.reportTitle}>{report.title}</h2>
      <p className={styles.note}>Question: {report.question}</p>
      {report.summary && <p className={styles.reportSummary}>{report.summary}</p>}
      <p className={styles.reportCounts} data-testid="report-counts">
        {report.verifiedCount} verified · {report.unconfirmedCount} couldn&apos;t confirm. “Verified” means Nythra found the claim in the text of a cited page.
      </p>

      {report.sections.map((section) => (
        <div key={section.heading} className={styles.reportSection}>
          <h3 className={styles.sectionTitle}>{section.heading}</h3>
          <ul className={styles.claims}>
            {section.claims.map((claim, index) => (
              <li key={index} className={styles.claim} data-testid="claim" data-verified={claim.verified ? "yes" : "no"}>
                <span>
                  {claim.text}
                  {claim.sources.map((id) => (
                    <a key={id} href={`#source-${id}`} className={styles.cite} aria-label={`Source ${id}`} data-testid="citation">
                      [{id}]
                    </a>
                  ))}
                </span>
                <span className={claim.verified ? styles.verified : styles.unconfirmed}>{claim.verified ? "Verified" : "Couldn't confirm"}</span>
                {claim.evidence && (
                  <details className={styles.evidence}>
                    <summary>What the source says</summary>
                    <blockquote>
                      Source {claim.evidence.source}: “{claim.evidence.excerpt}”
                    </blockquote>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}

      <h3 className={styles.sectionTitle}>Sources</h3>
      <ol className={styles.sources} data-testid="report-sources">
        {report.sources.map((source) => (
          <li key={source.id} id={`source-${source.id}`} value={source.id}>
            <a href={source.url} target="_blank" rel="noopener noreferrer nofollow" data-testid="source-link">
              {source.title}
            </a>
            <span className={styles.sourceMeta}>
              {source.url} · accessed {source.accessedAt.slice(0, 10)}
              {source.publishedAt ? ` · published ${source.publishedAt.slice(0, 10)}` : ""}
            </span>
          </li>
        ))}
      </ol>

      <div className={styles.actions}>
        <button type="button" className={styles.button} disabled={busy !== null} onClick={() => exportAs("md")}>
          {busy === "md" ? "Preparing…" : "Download Markdown"}
        </button>
        <button type="button" className={styles.button} disabled={busy !== null} onClick={() => exportAs("pdf")}>
          {busy === "pdf" ? "Preparing…" : "Download PDF"}
        </button>
        <button type="button" className={styles.button} disabled={busy !== null} onClick={() => exportAs("docx")}>
          {busy === "docx" ? "Preparing…" : "Download Word"}
        </button>
        <button type="button" className={styles.primaryButton} onClick={askAbout}>
          Ask Nythra about this report
        </button>
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <SaveToLibrary request={() => ({ kind: "research-report", taskId })} />
    </section>
  );
}
