"use client";

import { useRouter } from "next/navigation";
import { GRADE_RULES } from "@nythra/shared";
import type { Finding, ShieldReport, Seal } from "@nythra/shared";
import { SaveToLibrary } from "@/components/SaveToLibrary";
import { openChatWithContext } from "@/lib/chat-context";
import { simplePdf } from "@/lib/pdf-simple";
import { download } from "@/lib/report-export";
import styles from "./shield.module.css";

const KIND_TITLE: Record<ShieldReport["kind"], string> = {
  site: "Site Check",
  dependencies: "Dependency Check",
  secrets: "Secret Leak Check",
  cicd: "CI/CD Check",
  injection: "Prompt Injection Scan",
  visibility: "Visibility Check",
  "quantum-tls": "Post-Quantum TLS Check",
  "quantum-ssh": "Post-Quantum SSH Check",
  "quantum-code": "Crypto Inventory",
  "quantum-wallet": "Wallet Exposure Check",
  "mcp-config": "MCP Config Check",
  "mcp-tools": "Tool & Skill Check",
  "mcp-remote": "Remote MCP Check",
  accessibility: "Accessibility Check",
};

/** A Shield report: grade, findings with evidence, fix and references, what passed, PDF, and help in chat. */
export function ReportView({ report, seal, saveable = true }: { report: ShieldReport; seal?: Seal | null; saveable?: boolean }) {
  const router = useRouter();

  function ask(finding: Finding) {
    openChatWithContext(
      {
        workspace: report.kind.startsWith("quantum-") ? "quantum" : report.kind === "accessibility" ? "studio" : "shield",
        context: {
          title: `${KIND_TITLE[report.kind]}: ${finding.title}`,
          items: [
            { label: "Checked", body: report.target },
            { label: "Finding", body: `${finding.title} (${finding.severity})` },
            { label: "Evidence", body: finding.evidence },
            { label: "Impact", body: finding.impact },
            { label: "Suggested fix", body: finding.fix },
          ],
        },
        prompt: "How do I fix this on my own setup? ",
      },
      router.push,
    );
  }

  async function exportPdf() {
    const blob = await simplePdf(`${KIND_TITLE[report.kind]}: ${report.target}`, [
      { text: `Grade ${report.grade} · score ${report.score}/100 · checked ${report.checkedAt.slice(0, 16).replace("T", " ")} UTC`, bold: true },
      { text: GRADE_RULES, size: 8.5, muted: true },
      ...report.findings.flatMap((finding) => [
        { text: `[${finding.severity.toUpperCase()}] ${finding.title}`, bold: true },
        { text: `Evidence: ${finding.evidence}`, size: 9 },
        { text: `Impact: ${finding.impact}`, size: 9 },
        { text: `Fix: ${finding.fix}`, size: 9 },
        { text: `References: ${finding.refs.map((ref) => `${ref.label} (${ref.url})`).join("; ")}`, size: 8.5, muted: true },
      ]),
      ...(report.passed.length ? [{ text: "Passed", bold: true }, { text: report.passed.map((item) => `• ${item}`).join("\n"), size: 9 }] : []),
      ...(report.notes.length ? [{ text: "Notes", bold: true }, { text: report.notes.map((item) => `• ${item}`).join("\n"), size: 9, muted: true }] : []),
      { text: "Passive, defensive checks by Nythra Shield. Not a penetration test or an audit.", size: 8.5, muted: true },
    ]);
    download(blob, `nythra-${report.kind}-report.pdf`);
  }

  return (
    <section className={styles.report} aria-label={`${KIND_TITLE[report.kind]} report`} data-testid="shield-report" data-grade={report.grade}>
      <header className={styles.reportHead}>
        <div className={`${styles.grade} ${styles[`grade${report.grade}`] ?? ""}`} data-testid="shield-grade">
          {report.grade}
        </div>
        <div>
          <h2 className={styles.reportTitle}>{KIND_TITLE[report.kind]}</h2>
          <p className={styles.target}>{report.target}</p>
          <p className={styles.note} data-testid="shield-score">
            Score {report.score}/100 · {report.findings.length} finding{report.findings.length === 1 ? "" : "s"}
          </p>
        </div>
      </header>
      <details className={styles.rules}>
        <summary>How the grade works</summary>
        <p>{GRADE_RULES}</p>
      </details>
      <ol className={styles.findings}>
        {report.findings.map((finding) => (
          <li key={finding.id} className={styles.finding} data-testid="finding" data-severity={finding.severity} data-id={finding.id}>
            <div className={styles.findingHead}>
              <span className={`${styles.severity} ${styles[finding.severity]}`}>{finding.severity}</span>
              <h3 className={styles.findingTitle}>{finding.title}</h3>
            </div>
            <pre className={styles.evidence} data-testid="finding-evidence">
              {finding.evidence}
            </pre>
            <p>
              <strong>Impact.</strong> {finding.impact}
            </p>
            <p>
              <strong>Fix.</strong> {finding.fix}
            </p>
            <p className={styles.refs}>
              {finding.refs.map((ref) => (
                <a key={ref.label} href={ref.url} target="_blank" rel="noopener noreferrer">
                  {ref.label}
                </a>
              ))}
            </p>
            {finding.severity !== "info" && (
              <button type="button" className={styles.textButton} onClick={() => ask(finding)}>
                Ask Nythra how to fix this
              </button>
            )}
          </li>
        ))}
      </ol>
      {report.passed.length > 0 && (
        <div className={styles.passed} data-testid="shield-passed">
          <h3 className={styles.sub}>Passed</h3>
          <ul>
            {report.passed.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      {report.notes.map((note) => (
        <p key={note} className={styles.note}>
          {note}
        </p>
      ))}
      <div className={styles.actions}>
        <button type="button" className={styles.button} onClick={exportPdf}>
          Download PDF
        </button>
      </div>
      {saveable && <SaveToLibrary request={() => ({ kind: "shield-report", title: `${KIND_TITLE[report.kind]}: ${report.target}`, content: report, seal: seal ?? undefined })} />}
    </section>
  );
}
