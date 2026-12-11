/** What File Lab knows about an opened file. Everything here lives in the browser. */

export type FileKind = "pdf" | "docx" | "xlsx" | "pptx" | "csv" | "txt";

export const KIND_LABELS: Record<FileKind, string> = {
  pdf: "PDF",
  docx: "Word document",
  xlsx: "Excel workbook",
  pptx: "PowerPoint presentation",
  csv: "CSV table",
  txt: "Text file",
};

/** A cell: numbers are numbers, dates are ISO strings (YYYY-MM-DD), empty is null. */
export type Cell = string | number | boolean | null;
export type ColumnType = "number" | "text" | "date" | "boolean";
export type Column = { name: string; type: ColumnType };

export type Table = {
  /** "Sheet1", "Table 2"… */
  name: string;
  columns: Column[];
  rows: Cell[][];
};

/** A part of a document: a page, a slide, or a run of paragraphs. */
export type Section = { label: string; text: string };

export type ParsedFile = {
  kind: FileKind;
  name: string;
  size: number;
  sections: Section[];
  tables: Table[];
  /** Honest notes about what was or was not read ("Formulas are read as their saved values"…). */
  notes: string[];
};

export type ParseResult = { ok: true; file: ParsedFile } | { ok: false; error: string };
