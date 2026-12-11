import type { Cell, Column, ColumnType, Table } from "./types";

/**
 * Turning raw cells into a typed table: which row is the header, which columns are numbers,
 * dates or text. Numbers keep their full value; nothing is rounded. Pure.
 */

const CURRENCY = /^[\s]*[-−(]?\s*[$€£¥₹₩₽]?\s*/;

/**
 * "1,234.56", "1.234,56", "$1,200", "12%", "(300)", "−4" → a number; anything else → null.
 * `decimal` says which mark is the decimal point when both could be (decided per column).
 */
export function parseNumber(raw: string, decimal: "." | "," = "."): number | null {
  let text = raw.trim().replace(/ /g, " ");
  if (!text || text.length > 40) return null;
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  text = text.replace(/^[-−]\s*/, () => {
    negative = !negative;
    return "";
  });
  text = text.replace(CURRENCY, "").replace(/\s*(%|[$€£¥₹₩₽]|usd|eur|idr|rp)\s*$/i, "").replace(/^rp\.?\s*/i, "");
  if (decimal === ".") {
    if (!/^\d{1,3}(,\d{3})*(\.\d+)?$|^\d+(\.\d+)?$|^\.\d+$/.test(text)) return null;
    text = text.replace(/,/g, "");
  } else {
    if (!/^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$/.test(text)) return null;
    text = text.replace(/\./g, "").replace(",", ".");
  }
  const value = Number(text);
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

/** Which decimal mark a column uses: "1.234,5" style only if no value reads the "1,234.5" way. */
export function decimalMarkOf(values: string[]): "." | "," {
  let dot = 0;
  let comma = 0;
  for (const value of values) {
    if (parseNumber(value, ".") !== null && /\.\d{1,2}$|^\d+$/.test(value.trim())) dot++;
    if (/,\d{1,2}$/.test(value.trim()) && parseNumber(value, ",") !== null) comma++;
  }
  return comma > dot ? "," : ".";
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ][\d:.]+Z?)?$/;

/** An ISO date (YYYY-MM-DD) from common written forms, or null. */
export function parseDate(raw: string): string | null {
  const text = raw.trim();
  const iso = ISO_DATE.exec(text);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const slash = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(text);
  if (slash) return `${slash[1]}-${slash[2]!.padStart(2, "0")}-${slash[3]!.padStart(2, "0")}`;
  return null;
}

/** Infers a column's type from its non-empty values: at least 90% must fit. */
export function inferType(values: Cell[]): { type: ColumnType; decimal: "." | "," } {
  const present = values.filter((value) => value !== null && value !== "");
  if (!present.length) return { type: "text", decimal: "." };
  const strings = present.map((value) => String(value));
  const decimal = decimalMarkOf(strings);
  const share = (test: (value: Cell) => boolean) => present.filter(test).length / present.length;
  if (share((value) => typeof value === "boolean" || /^(true|false)$/i.test(String(value))) >= 0.9) return { type: "boolean", decimal };
  if (share((value) => typeof value === "number" || parseNumber(String(value), decimal) !== null) >= 0.9) return { type: "number", decimal };
  if (share((value) => parseDate(String(value)) !== null) >= 0.9) return { type: "date", decimal };
  return { type: "text", decimal };
}

function convert(value: Cell, type: ColumnType, decimal: "." | ","): Cell {
  if (value === null || value === "") return null;
  if (type === "number") return typeof value === "number" ? value : parseNumber(String(value), decimal);
  if (type === "date") return parseDate(String(value));
  if (type === "boolean") return typeof value === "boolean" ? value : /^true$/i.test(String(value));
  return typeof value === "string" ? value.trim() : String(value);
}

/** True if the first row looks like column names (text, mostly distinct) above data. */
export function hasHeader(matrix: Cell[][]): boolean {
  const [first, ...rest] = matrix;
  if (!first || !rest.length) return false;
  const filled = first.filter((cell) => cell !== null && cell !== "");
  if (filled.length < Math.max(1, Math.ceil(first.length / 2))) return false;
  if (filled.some((cell) => typeof cell !== "string" || parseNumber(cell) !== null)) return false;
  return new Set(filled.map((cell) => String(cell).trim().toLowerCase())).size === filled.length;
}

/** A typed table from raw cells. Empty trailing rows and columns are dropped. */
export function buildTable(name: string, matrix: Cell[][]): Table | null {
  const rows = matrix.filter((row) => row.some((cell) => cell !== null && String(cell).trim() !== ""));
  if (!rows.length) return null;
  const width = Math.max(...rows.map((row) => row.length));
  const square = rows.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? null));
  const header = hasHeader(square);
  const names = header
    ? square[0]!.map((cell, index) => (cell === null || String(cell).trim() === "" ? `Column ${index + 1}` : String(cell).trim()))
    : Array.from({ length: width }, (_, index) => `Column ${index + 1}`);
  // Repeated names get a number, so every column can be named in a question.
  const seen = new Map<string, number>();
  const unique = names.map((columnName) => {
    const count = (seen.get(columnName) ?? 0) + 1;
    seen.set(columnName, count);
    return count === 1 ? columnName : `${columnName} (${count})`;
  });
  const body = header ? square.slice(1) : square;
  const columns: Column[] = [];
  const kinds = unique.map((columnName, index) => {
    const inferred = inferType(body.map((row) => row[index] ?? null));
    columns.push({ name: columnName, type: inferred.type });
    return inferred;
  });
  return {
    name,
    columns,
    rows: body.map((row) => row.map((cell, index) => convert(cell, kinds[index]!.type, kinds[index]!.decimal))),
  };
}
