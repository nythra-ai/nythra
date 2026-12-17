"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { strToU8, zipSync } from "fflate";
import type { FixFile, MeResponse, Seal, VisibilityReport } from "@nythra/shared";
import { SaveToLibrary } from "@/components/SaveToLibrary";
import { apiGet, apiSend } from "@/lib/api";
import { clearRecipe, peekRecipe } from "@/lib/recipe-handoff";
import { download } from "@/lib/report-export";
import { refreshStatus } from "@/lib/status";
import { ReportView } from "../shield/ReportView";
import styles from "../shield/shield.module.css";

export function Visibility({ embedded = false }: { embedded?: boolean } = {}) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [url, setUrl] = useState("");
  const [speed, setSpeed] = useState(true);
  const [busy, setBusy] = useState<"check" | "full" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<VisibilityReport | null>(null);
  const [seal, setSeal] = useState<Seal | null>(null);

  useEffect(() => {
    apiGet<MeResponse>("/me").then((result) => {
      // A recipe (handed over in this tab) fills in the address; the check still waits for the button.
      const recipe = new URLSearchParams(window.location.search).get("recipe") ? peekRecipe("visibility") : null;
      if (recipe) {
        clearRecipe();
        setUrl(recipe.url.slice(0, 500));
      }
      setSignedIn(result.ok ? Boolean(result.data.user) : false);
    });
  }, []);

  async function run(kind: "check" | "full") {
    setBusy(kind);
    setError(null);
    setReport(null);
    const result = await apiSend<{ report: VisibilityReport; seal: Seal }>("POST", `/visibility/${kind}`, { url, speed });
    setBusy(null);
    void refreshStatus();
    if (result.ok) {
      setReport(result.data.report);
      setSeal(result.data.seal);
    }
    else setError(result.error);
  }

  return (
    <div className={styles.page}>
      {!embedded && (
        <>
          <h1 className={styles.title}>Visibility Check</h1>
        <p className={styles.lead}>
          Is a page easy to find on Google and ready for AI crawlers? Nythra reads it once, as a polite crawler that follows robots.txt, and
          gives you files to fix what it finds. No AI is used in this check.
        </p>
        </>
      )}
      {signedIn !== null && (
        <form
          className={styles.panel}
          onSubmit={(event) => {
            event.preventDefault();
            void run("check");
          }}
        >
          <label className={styles.label} htmlFor="visibility-url">
            Page address
          </label>
          <input id="visibility-url" className={styles.input} value={url} placeholder="https://example.com" onChange={(event) => setUrl(event.target.value)} />
          <label className={styles.radio}>
            <input type="checkbox" checked={speed} onChange={(event) => setSpeed(event.target.checked)} />
            Include speed (Google PageSpeed Insights and real-user data; adds up to a minute)
          </label>
          <div className={styles.actions}>
            <button type="submit" className={styles.primaryButton} disabled={busy !== null || !url.trim()}>
              {busy === "check" ? "Checking…" : "Visibility Check"}
            </button>
            <button type="button" className={styles.button} disabled={busy !== null || !url.trim()} onClick={() => run("full")}>
              {busy === "full" ? "Checking…" : "Full Site Check (with Shield)"}
            </button>
          </div>
          <p className={styles.note}>
            One page per check. A Visibility Check uses 1 of today&apos;s visibility checks; a Full Site Check adds Shield&apos;s security
            analysis of the same visit and also uses 1 Shield check.
          </p>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
        </form>
      )}
      {report && seal && <VisibilityResult report={report} seal={seal} />}
    </div>
  );
}

function VisibilityResult({ report, seal }: { report: VisibilityReport; seal: Seal }) {
  const files = report.fixKit;
  const zip = () => {
    const data = zipSync(Object.fromEntries(files.map((file) => [file.name, strToU8(file.content)])));
    download(new Blob([data as BlobPart], { type: "application/zip" }), "nythra-fix-kit.zip");
  };
  return (
    <>
      <ReportView report={report} saveable={false} />

      <section className={styles.report} aria-label="Speed" data-testid="speed">
        <h2 className={styles.reportTitle}>Speed (mobile)</h2>
        {report.speed.available ? (
          <>
            <p data-testid="speed-score">
              Performance score: <strong>{report.speed.performanceScore ?? "–"}</strong>/100 (Lighthouse lab test by Google PageSpeed Insights)
            </p>
            <ul className={styles.metrics}>
              {report.speed.lab.map((metric) => (
                <li key={metric.name} data-rating={metric.rating ?? ""}>
                  {metric.name}: {metric.value}
                </li>
              ))}
            </ul>
            {report.speed.field ? (
              <>
                <h3 className={styles.sub}>Real visitors ({report.speed.field.scope === "page" ? "this page" : "whole site"}, Chrome UX Report)</h3>
                <ul className={styles.metrics} data-testid="speed-field">
                  {report.speed.field.metrics.map((metric) => (
                    <li key={metric.name} data-rating={metric.rating ?? ""}>
                      {metric.name}: {metric.value} ({metric.rating?.replace("-", " ")})
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className={styles.note} data-testid="speed-no-field">
                {report.speed.fieldNote}
              </p>
            )}
          </>
        ) : (
          <p className={styles.note} data-testid="speed-unavailable">
            {report.speed.reason}
          </p>
        )}
      </section>

      <section className={styles.report} aria-label="AI crawlers" data-testid="ai-bots">
        <h2 className={styles.reportTitle}>AI crawlers and robots.txt</h2>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Bot</th>
              <th scope="col">Run by</th>
              <th scope="col">Purpose</th>
              <th scope="col">This page</th>
            </tr>
          </thead>
          <tbody>
            {report.aiBots.map((bot) => (
              <tr key={bot.token} data-testid="ai-bot" data-token={bot.token} data-allowed={bot.allowed ? "yes" : "no"}>
                <td>{bot.token}</td>
                <td>{bot.owner}</td>
                <td>{bot.purpose === "training" ? "Training" : bot.purpose === "search" ? "AI search" : "Fetch for a person"}</td>
                <td className={bot.allowed ? styles.added : styles.removed}>{bot.allowed ? "Allowed" : "Blocked"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={styles.report} aria-label="Structured data" data-testid="schema">
        <h2 className={styles.reportTitle}>Structured data</h2>
        {report.schema.length ? (
          <ul className={styles.metrics}>
            {report.schema.map((item, index) => (
              <li key={index} data-testid="schema-item" data-valid={item.valid ? "yes" : "no"}>
                {item.type} ({item.source === "json-ld" ? "JSON-LD" : "microdata"}): {item.valid ? "valid" : item.problems.join("; ")}
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.note}>None on this page.</p>
        )}
      </section>

      <section className={styles.report} aria-label="Fix Kit" data-testid="fix-kit">
        <h2 className={styles.reportTitle}>Fix Kit</h2>
        {files.length === 0 ? (
          <p className={styles.note}>Nothing to fix with a file for this page.</p>
        ) : (
          <>
            <ul className={styles.kit}>
              {files.map((file) => (
                <FixFileItem key={file.name} file={file} />
              ))}
            </ul>
            <div className={styles.actions}>
              <button type="button" className={styles.primaryButton} onClick={zip}>
                Download all as ZIP
              </button>
            </div>
          </>
        )}
      </section>

      {report.security && <ReportView report={report.security} saveable={false} />}
      <section className={styles.report} aria-label="Save">
        <h2 className={styles.reportTitle}>Keep or share this report</h2>
        <SaveToLibrary request={() => ({ kind: "visibility-report", title: `${report.security ? "Full Site Check" : "Visibility Check"}: ${report.target}`, content: report, seal })} />
        <p className={styles.note}>
          <Link href={`/app/watchers?kind=site-health&site=${encodeURIComponent(report.target)}`} data-testid="watch-site">
            Watch this site every week
          </Link>
          : a Drift Watch runs this check again without AI and tells you when something breaks or gets fixed.
        </p>
      </section>
    </>
  );
}

function FixFileItem({ file }: { file: FixFile }) {
  return (
    <li data-testid="fix-file" data-name={file.name}>
      <div className={styles.kitHead}>
        <strong>{file.name}</strong>
        <button type="button" className={styles.button} onClick={() => download(new Blob([file.content], { type: file.mime }), file.name)}>
          Download {file.name}
        </button>
      </div>
      <p className={styles.note}>{file.why}</p>
      <pre className={styles.evidence}>{file.content}</pre>
    </li>
  );
}
