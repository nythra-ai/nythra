"use client";

import { useMemo, useRef, useState } from "react";
import { diffLines, diffTables, documentLines, numberChanges } from "@/lib/files/diff";
import type { ParsedFile } from "@/lib/files/types";
import { cellText } from "./TablePreview";
import { openLocalFile } from "./open-local";
import styles from "./files.module.css";

export function Compare({ first }: { first: ParsedFile }) {
  const [second, setSecond] = useState<ParsedFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const result = useMemo(() => {
    if (!second) return null;
    const spreadsheets = (["xlsx", "csv"] as string[]).includes(first.kind) && (["xlsx", "csv"] as string[]).includes(second.kind);
    // Documents are compared by their text; tables are compared cell by cell when both have one.
    const tables = first.tables.length && second.tables.length ? diffTables(first.tables[0]!, second.tables[0]!) : null;
    if (spreadsheets) return { tables, text: null };
    const changes = diffLines(documentLines(first), documentLines(second));
    return { tables, text: { changes, numbers: numberChanges(changes) } };
  }, [first, second]);

  return (
    <div className={styles.panelBody}>
      <button type="button" className={styles.button} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? "Opening…" : second ? `Compared with ${second.name} (choose another)` : "Choose the second file"}
      </button>
      <input
        ref={input}
        type="file"
        className="sr-only"
        aria-label="Choose the second file"
        data-testid="compare-input"
        onChange={async (event) => {
          const picked = event.target.files?.[0];
          event.target.value = "";
          if (!picked) return;
          setBusy(true);
          setError(null);
          const opened = await openLocalFile(picked);
          setBusy(false);
          if (!opened.ok) setError(opened.error);
          else setSecond(opened.file);
        }}
      />
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {result?.text && (
        <div data-testid="compare-text">
          <p className={styles.note}>
            {result.text.changes.filter((change) => change.type === "removed").length} line(s) removed, {result.text.changes.filter((change) => change.type === "added").length} added.
          </p>
          {result.text.numbers.length > 0 && (
            <div className={styles.numberChanges} data-testid="number-changes">
              <h3 className={styles.sectionLabel}>Numbers that changed</h3>
              <ul>
                {result.text.numbers.map((change, index) => (
                  <li key={index} data-testid="number-change">
                    {change.before} → {change.after} <span className={styles.note}>in “{change.context}”</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <ol className={styles.diff}>
            {result.text.changes.map((change, index) =>
              change.type === "same" ? null : (
                <li key={index} className={change.type === "added" ? styles.added : styles.removed} data-testid={`line-${change.type}`}>
                  {change.type === "added" ? "+ " : "− "}
                  {change.text}
                </li>
              ),
            )}
          </ol>
        </div>
      )}
      {result?.tables && (
        <div data-testid="compare-tables">
          <h3 className={styles.sectionLabel}>Tables</h3>
          <p className={styles.note}>
            Rows matched on “{result.tables.keyColumn}”. {result.tables.changed.length} changed value{result.tables.changed.length === 1 ? "" : "s"},{" "}
            {result.tables.onlyInA.length} row{result.tables.onlyInA.length === 1 ? "" : "s"} only in {first.name}, {result.tables.onlyInB.length} only in {second!.name}.
          </p>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{result.tables.keyColumn}</th>
                <th scope="col">Column</th>
                <th scope="col">{first.name}</th>
                <th scope="col">{second!.name}</th>
              </tr>
            </thead>
            <tbody>
              {result.tables.changed.slice(0, 300).map((change, index) => (
                <tr key={index} data-testid="cell-change">
                  <td>{change.key}</td>
                  <td>{change.column}</td>
                  <td className={styles.removed}>{cellText(change.before)}</td>
                  <td className={styles.added}>{cellText(change.after)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.tables.onlyInA.length > 0 && <p className={styles.note}>Only in {first.name}: {result.tables.onlyInA.slice(0, 50).join(", ")}</p>}
          {result.tables.onlyInB.length > 0 && <p className={styles.note}>Only in {second!.name}: {result.tables.onlyInB.slice(0, 50).join(", ")}</p>}
        </div>
      )}
    </div>
  );
}
