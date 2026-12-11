import type { Cell, ParsedFile, Table } from "./types";

/** Comparing two documents: line differences in the text, and differences in numbers and tables. Pure. */

export type LineChange = { type: "same" | "added" | "removed"; text: string };

/**
 * Line diff (longest common subsequence). Long documents are compared after trimming the shared
 * start and end, and capped so the browser stays responsive.
 */
export function diffLines(a: string[], b: string[], maxLines = 4000): LineChange[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA).slice(0, maxLines);
  const midB = b.slice(start, endB).slice(0, maxLines);
  const n = midA.length;
  const m = midB.length;
  // lengths[i][j] = LCS length of midA[i:] and midB[j:]
  const lengths = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i]![j] = midA[i] === midB[j] ? lengths[i + 1]![j + 1]! + 1 : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!);
    }
  }
  const middle: LineChange[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      middle.push({ type: "same", text: midA[i]! });
      i++;
      j++;
    } else if (lengths[i + 1]![j]! >= lengths[i]![j + 1]!) {
      middle.push({ type: "removed", text: midA[i]! });
      i++;
    } else {
      middle.push({ type: "added", text: midB[j]! });
      j++;
    }
  }
  while (i < n) middle.push({ type: "removed", text: midA[i++]! });
  while (j < m) middle.push({ type: "added", text: midB[j++]! });
  return [
    ...a.slice(0, start).map((text) => ({ type: "same" as const, text })),
    ...middle,
    ...a.slice(endA).map((text) => ({ type: "same" as const, text })),
  ];
}

/** The lines of a document, without empty ones. */
export function documentLines(file: ParsedFile): string[] {
  return file.sections.flatMap((section) => section.text.split("\n")).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
}

export type NumberChange = { context: string; before: string; after: string };

const NUMBER = /[-−]?\d[\d,.]*\d|\d/g;

/** Numbers that changed between a removed line and the added line that replaced it. */
export function numberChanges(changes: LineChange[]): NumberChange[] {
  const result: NumberChange[] = [];
  for (let index = 0; index < changes.length; index++) {
    if (changes[index]!.type !== "removed") continue;
    // Pair a run of removed lines with the run of added lines right after it.
    let end = index;
    while (end < changes.length && changes[end]!.type === "removed") end++;
    let addedEnd = end;
    while (addedEnd < changes.length && changes[addedEnd]!.type === "added") addedEnd++;
    const removed = changes.slice(index, end);
    const added = changes.slice(end, addedEnd);
    removed.forEach((line, offset) => {
      const partner = added[offset];
      if (!partner) return;
      const before = line.text.match(NUMBER) ?? [];
      const after = partner.text.match(NUMBER) ?? [];
      if (before.length !== after.length) return;
      before.forEach((value, position) => {
        if (value !== after[position]) {
          const words = line.text.replace(NUMBER, "#").split(" ").slice(0, 12).join(" ");
          result.push({ context: words, before: value, after: after[position]! });
        }
      });
    });
    index = addedEnd - 1;
  }
  return result;
}

export type CellChange = { key: string; column: string; before: Cell; after: Cell };
export type TableDiff = {
  keyColumn: string;
  changed: CellChange[];
  onlyInA: string[];
  onlyInB: string[];
  sharedColumns: string[];
};

/** Compares two tables row by row, matching rows on the first column (their key). */
export function diffTables(a: Table, b: Table): TableDiff {
  const keyColumn = a.columns[0]?.name ?? "Column 1";
  const bKey = b.columns.findIndex((column) => column.name === keyColumn);
  const keyB = bKey >= 0 ? bKey : 0;
  const shared = a.columns.map((column) => column.name).filter((name, index) => index > 0 && b.columns.some((other) => other.name === name));
  const rowsA = new Map(a.rows.map((row) => [String(row[0] ?? ""), row]));
  const rowsB = new Map(b.rows.map((row) => [String(row[keyB] ?? ""), row]));
  const changed: CellChange[] = [];
  for (const [key, row] of rowsA) {
    const other = rowsB.get(key);
    if (!other) continue;
    for (const name of shared) {
      const before = row[a.columns.findIndex((column) => column.name === name)] ?? null;
      const after = other[b.columns.findIndex((column) => column.name === name)] ?? null;
      if (before !== after) changed.push({ key, column: name, before, after });
    }
  }
  return {
    keyColumn,
    changed,
    onlyInA: [...rowsA.keys()].filter((key) => !rowsB.has(key)),
    onlyInB: [...rowsB.keys()].filter((key) => !rowsA.has(key)),
    sharedColumns: shared,
  };
}
