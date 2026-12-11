"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { MeResponse } from "@nythra/shared";
import { apiGet } from "@/lib/api";
import { KIND_LABELS } from "@/lib/files/types";
import type { ParsedFile } from "@/lib/files/types";
import { AskText } from "./AskText";
import { Compare } from "./Compare";
import { NumbersPanel } from "./NumbersPanel";
import { openLocalFile } from "./open-local";
import { TablePreview } from "./TablePreview";
import styles from "./files.module.css";

type Tab = "content" | "numbers" | "ask" | "compare";

export function FileLab() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [file, setFile] = useState<ParsedFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("content");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    apiGet<MeResponse>("/me").then((result) => setSignedIn(result.ok ? Boolean(result.data.user) : false));
  }, []);

  async function open(selected: File | undefined) {
    if (!selected) return;
    setBusy(true);
    setError(null);
    const result = await openLocalFile(selected);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setFile(result.file);
    setTab(result.file.tables.length ? "numbers" : "content");
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>File Lab</h1>
      <p className={styles.lead}>
        Open a PDF, Word, Excel, CSV, PowerPoint or text file. It is read here in your browser and is not uploaded. Numbers are
        computed by code, with the formula shown; only what a question needs is sent to the AI, and you see it first.
      </p>

      {signedIn === false && (
        <p className={styles.panel} data-testid="files-sign-in">
          File Lab needs an account, so your daily allowance is your own.{" "}
          <Link href="/app/login" className={styles.link}>
            Sign in
          </Link>{" "}
          to start.
        </p>
      )}

      {signedIn && (
        <>
          <div
            className={styles.drop}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              void open(event.dataTransfer.files[0]);
            }}
          >
            <p>Drop a file here, or</p>
            <button type="button" className={styles.primaryButton} disabled={busy} onClick={() => input.current?.click()}>
              {busy ? "Opening…" : "Choose a file"}
            </button>
            <input
              ref={input}
              type="file"
              className="sr-only"
              aria-label="Choose a file"
              data-testid="file-input"
              accept=".pdf,.docx,.xlsx,.pptx,.csv,.tsv,.txt,.md"
              onChange={(event) => {
                void open(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <p className={styles.note}>Up to 10 MB. Opening a file uses 1 of today&apos;s file uploads (only its name, kind and size are counted).</p>
          </div>
          {error && (
            <p className={styles.error} role="alert" data-testid="file-error">
              {error}
            </p>
          )}
        </>
      )}

      {file && (
        <section className={styles.file} aria-label={file.name} data-testid="file-view" data-kind={file.kind}>
          <header className={styles.fileHead}>
            <h2 className={styles.fileName}>{file.name}</h2>
            <p className={styles.note} data-testid="file-summary">
              {KIND_LABELS[file.kind]} · {(file.size / 1024).toFixed(1)} KB · {file.sections.length} part{file.sections.length === 1 ? "" : "s"}
              {file.tables.length ? ` · ${file.tables.length} table${file.tables.length === 1 ? "" : "s"}` : ""}
            </p>
            {file.notes.map((note) => (
              <p key={note} className={styles.note}>
                {note}
              </p>
            ))}
          </header>
          <div className={styles.tabs} role="tablist">
            {(
              [
                ["content", "Content"],
                ...(file.tables.length ? [["numbers", "Ask about the numbers"] as const] : []),
                ["ask", "Ask about the text"],
                ["compare", "Compare with another file"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? styles.tabActive : styles.tab} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
          {tab === "content" && <Content file={file} />}
          {tab === "numbers" && <NumbersPanel file={file} />}
          {tab === "ask" && <AskText file={file} />}
          {tab === "compare" && <Compare first={file} />}
        </section>
      )}
    </div>
  );
}

function Content({ file }: { file: ParsedFile }) {
  // Spreadsheets are their tables; documents are their text, with any tables after it.
  const sheet = file.kind === "xlsx" || file.kind === "csv";
  return (
    <div className={styles.content} data-testid="file-content">
      {!sheet &&
        file.sections.slice(0, 40).map((section) => (
          <article key={section.label} className={styles.section}>
            <h3 className={styles.sectionLabel}>{section.label}</h3>
            <p className={styles.sectionText}>{section.text.length > 2000 ? `${section.text.slice(0, 2000)}…` : section.text}</p>
          </article>
        ))}
      {!sheet && file.sections.length > 40 && <p className={styles.note}>Showing the first 40 of {file.sections.length} parts.</p>}
      {file.tables.map((table) => (
        <TablePreview key={table.name} table={table} limit={20} />
      ))}
    </div>
  );
}
