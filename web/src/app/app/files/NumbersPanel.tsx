"use client";

import { useMemo, useState } from "react";
import type { FileAnswerContent } from "@nythra/shared";
import { SaveToLibrary } from "@/components/SaveToLibrary";
import { apiSend } from "@/lib/api";
import { chartFor, chartSvg } from "@/lib/files/chart";
import { formatNumber, QueryError, runQuery, validateQuery } from "@/lib/files/compute";
import type { QueryResult } from "@/lib/files/compute";
import { toCsv } from "@/lib/files/csv";
import type { ParsedFile } from "@/lib/files/types";
import { toXlsx } from "@/lib/files/xlsx-write";
import { simplePdf } from "@/lib/pdf-simple";
import { download } from "@/lib/report-export";
import { cellText, TablePreview } from "./TablePreview";
import styles from "./files.module.css";

type Sent = { question: string; table: string; columns: string[]; sampleRows: unknown[][]; rowCount: number };
type Answer = { title: string; result: QueryResult; sent: Sent };

const SAMPLE_ROWS = 5;

export function NumbersPanel({ file }: { file: ParsedFile }) {
  const [tableIndex, setTableIndex] = useState(0);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentOnError, setSentOnError] = useState<Sent | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const table = file.tables[tableIndex]!;

  async function ask(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSentOnError(null);
    setAnswer(null);
    // Only the column names and the first few rows go to the AI, to show it the formats.
    const response = await apiSend<{ title: string; query: unknown; sent: Sent; error?: string }>("POST", "/files/query", {
      question,
      table: { name: table.name, columns: table.columns, sample: table.rows.slice(0, SAMPLE_ROWS), rowCount: table.rows.length },
    });
    setBusy(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    const checked = validateQuery(table, response.data.query);
    if ("error" in checked) {
      setError(`Nythra could not turn that into a calculation: ${checked.error}`);
      setSentOnError(response.data.sent);
      return;
    }
    try {
      setAnswer({ title: response.data.title, result: runQuery(table, checked.query), sent: response.data.sent });
    } catch (problem) {
      setError(problem instanceof QueryError ? problem.message : "The calculation could not be run.");
      setSentOnError(response.data.sent);
    }
  }

  return (
    <div className={styles.panelBody}>
      {file.tables.length > 1 && (
        <label className={styles.label}>
          Table{" "}
          <select className={styles.select} value={tableIndex} onChange={(event) => setTableIndex(Number(event.target.value))}>
            {file.tables.map((item, index) => (
              <option key={item.name} value={index}>
                {item.name} ({item.rows.length} rows)
              </option>
            ))}
          </select>
        </label>
      )}
      <form className={styles.ask} onSubmit={ask}>
        <label className={styles.label} htmlFor="numbers-question">
          Your question about “{table.name}”
        </label>
        <input
          id="numbers-question"
          className={styles.input}
          value={question}
          maxLength={500}
          placeholder="For example: total Amount by Region, highest first"
          onChange={(event) => setQuestion(event.target.value)}
        />
        <button type="submit" className={styles.primaryButton} disabled={busy || question.trim().length < 3}>
          {busy ? "Working it out…" : "Work it out"}
        </button>
        <p className={styles.note}>
          Sent to the AI: your question, the column names and the first {Math.min(SAMPLE_ROWS, table.rows.length)} rows (to show the formats). The AI
          chooses the calculation; your browser runs it on all {table.rows.length} rows.
        </p>
      </form>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {sentOnError && <SentBox sent={sentOnError} />}
      {answer && <AnswerView answer={answer} fileName={file.name} />}
    </div>
  );
}

function SentBox({ sent }: { sent: Sent }) {
  return (
    <details className={styles.sent} data-testid="sent-to-ai">
      <summary>What was sent to the AI</summary>
      <pre>{JSON.stringify(sent, null, 2)}</pre>
    </details>
  );
}

function AnswerView({ answer, fileName }: { answer: Answer; fileName: string }) {
  const { result } = answer;
  const chart = useMemo(() => chartFor(result.table), [result.table]);
  const svg = useMemo(() => (chart ? chartSvg(chart, answer.title) : null), [chart, answer.title]);
  const base = answer.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "result";
  const header = result.table.columns.map((column) => column.name);

  const summaryLines = () => [
    `Question: ${answer.sent.question}`,
    `File: ${fileName}, table “${answer.sent.table}”`,
    `Computed: ${result.formula}`,
    `Rows used: ${result.rowsUsed} of ${result.rowsTotal}`,
    result.value !== null ? `Answer: ${formatNumber(result.value)}` : "",
  ].filter(Boolean);

  async function exportAs(kind: "csv" | "xlsx" | "svg" | "png" | "md" | "pdf") {
    if (kind === "csv") download(new Blob([toCsv(header, result.table.rows)], { type: "text/csv;charset=utf-8" }), `${base}.csv`);
    if (kind === "xlsx") download(new Blob([toXlsx("Result", header, result.table.rows) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${base}.xlsx`);
    if (kind === "svg" && svg) download(new Blob([svg], { type: "image/svg+xml" }), `${base}.svg`);
    if (kind === "png" && svg) {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width * 2;
      canvas.height = image.height * 2;
      const context = canvas.getContext("2d")!;
      context.scale(2, 2);
      context.drawImage(image, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (blob) download(blob, `${base}.png`);
    }
    const tableText = [header.join("\t"), ...result.table.rows.slice(0, 500).map((row) => row.map(cellText).join("\t"))].join("\n");
    if (kind === "md") {
      const md = [
        `# ${answer.title}`,
        "",
        ...summaryLines().map((line) => `- ${line}`),
        "",
        `| ${header.join(" | ")} |`,
        `| ${header.map(() => "---").join(" | ")} |`,
        ...result.table.rows.slice(0, 500).map((row) => `| ${row.map((cell) => cellText(cell).replace(/\|/g, "\\|")).join(" | ")} |`),
        "",
        "_Computed by Nythra File Lab in the browser; the AI only chose the calculation._",
      ].join("\n");
      download(new Blob([md], { type: "text/markdown;charset=utf-8" }), `${base}.md`);
    }
    if (kind === "pdf") {
      download(
        await simplePdf(answer.title, [
          ...summaryLines().map((text) => ({ text })),
          { text: tableText, size: 9 },
          { text: "Computed by Nythra File Lab in the browser; the AI only chose the calculation.", size: 8.5, muted: true },
        ]),
        `${base}.pdf`,
      );
    }
  }

  return (
    <section className={styles.answer} aria-label="Answer" data-testid="numbers-answer">
      <h3 className={styles.answerTitle}>{answer.title}</h3>
      {result.value !== null && (
        <p className={styles.value} data-testid="answer-value" data-value={String(result.value)}>
          {formatNumber(result.value)}
        </p>
      )}
      <p className={styles.formula} data-testid="answer-formula">
        {result.formula}
      </p>
      <p className={styles.note}>
        Computed in your browser from {result.rowsUsed} of {result.rowsTotal} rows. The AI chose the calculation; it did not see the
        other rows or produce these numbers.
      </p>
      {result.value === null && <TablePreview table={result.table} testId="answer-table" />}
      {svg && <div className={styles.chart} data-testid="answer-chart" dangerouslySetInnerHTML={{ __html: svg }} />}
      <div className={styles.actions}>
        <button type="button" className={styles.button} onClick={() => exportAs("csv")}>
          Download CSV
        </button>
        <button type="button" className={styles.button} onClick={() => exportAs("xlsx")}>
          Download Excel
        </button>
        {svg && (
          <>
            <button type="button" className={styles.button} onClick={() => exportAs("png")}>
              Chart as PNG
            </button>
            <button type="button" className={styles.button} onClick={() => exportAs("svg")}>
              Chart as SVG
            </button>
          </>
        )}
        <button type="button" className={styles.button} onClick={() => exportAs("md")}>
          Summary as Markdown
        </button>
        <button type="button" className={styles.button} onClick={() => exportAs("pdf")}>
          Summary as PDF
        </button>
      </div>
      <SentBox sent={answer.sent} />
      <SaveToLibrary
        request={() => ({
          kind: "file-answer",
          title: answer.title,
          content: {
            fileName,
            question: answer.sent.question,
            title: answer.title,
            value: result.value,
            formula: result.formula,
            rowsUsed: result.rowsUsed,
            rowsTotal: result.rowsTotal,
            table: { name: result.table.name, columns: result.table.columns, rows: result.table.rows.slice(0, 500) },
          } satisfies FileAnswerContent,
        })}
      />
    </section>
  );
}
