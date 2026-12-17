import { readFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { runQuery, validateQuery, formatNumber } from "../src/lib/files/compute";
import { detectDelimiter, parseCsv, toCsv } from "../src/lib/files/csv";
import { diffLines, diffTables, documentLines, numberChanges } from "../src/lib/files/diff";
import { chartFor, chartSvg } from "../src/lib/files/chart";
import { excelDate, columnIndex } from "../src/lib/files/office";
import { parseNonPdf } from "../src/lib/files/parse";
import { checkFile, contentKind, MAX_FILE_BYTES } from "../src/lib/files/sniff";
import { buildTable, parseNumber, parseDate } from "../src/lib/files/table";
import type { ParsedFile, Table } from "../src/lib/files/types";
import { toXlsx } from "../src/lib/files/xlsx-write";

const FIXTURES = path.join(__dirname, "../../e2e/fixtures/files");
const bytes = (name: string) => new Uint8Array(readFileSync(path.join(FIXTURES, name)));
const open = (name: string): ParsedFile => {
  const result = parseNonPdf(name, bytes(name));
  if (!result.ok) throw new Error(result.error);
  return result.file;
};

/** The orders, read independently of File Lab (plain string splitting). */
const csvLines = readFileSync(path.join(FIXTURES, "example-orders.csv"), "utf8").trim().split(/\r?\n/).slice(1).map((line) => line.split(","));

describe("checking files", () => {
  it("tells kinds apart by content", () => {
    expect(contentKind(bytes("example-notes.pdf"))).toBe("pdf");
    expect(contentKind(bytes("example-plan.docx"))).toBe("docx");
    expect(contentKind(bytes("example-orders.xlsx"))).toBe("xlsx");
    expect(contentKind(bytes("example-slides.pptx"))).toBe("pptx");
    expect(contentKind(bytes("example-orders.csv"))).toBe("txt");
  });

  it("refuses a renamed file, an unknown extension, an empty file and anything over 10 MB", () => {
    expect(checkFile("fake-orders.xlsx", bytes("fake-orders.xlsx"))).toEqual({ ok: false, error: "This file is named .xlsx, but its content is a PDF file. It was not opened." });
    expect(checkFile("notes.exe", bytes("example-notes.txt")).ok).toBe(false);
    expect(checkFile("empty.txt", new Uint8Array()).ok).toBe(false);
    expect(checkFile("big.txt", new Uint8Array(MAX_FILE_BYTES + 1).fill(65))).toEqual({ ok: false, error: "This file is larger than 10 MB, the most File Lab opens." });
    expect(checkFile("orders.csv", bytes("example-orders.csv"))).toEqual({ ok: true, kind: "csv" });
  });
});

describe("reading each format", () => {
  it("reads CSV into a typed table", () => {
    const file = open("example-orders.csv");
    const table = file.tables[0]!;
    expect(table.columns.map((column) => `${column.name}:${column.type}`)).toEqual([
      "Order ID:text",
      "Region:text",
      "Product:text",
      "Quantity:number",
      "Unit price:number",
      "Amount:number",
      "Date:date",
    ]);
    expect(table.rows).toHaveLength(40);
    expect(table.rows[0]).toEqual(["ORD-001", csvLines[0]![1], csvLines[0]![2], Number(csvLines[0]![3]), Number(csvLines[0]![4]), Number(csvLines[0]![5]), csvLines[0]![6]]);
  });

  it("reads Excel: sheets, saved formula values and real dates", () => {
    const file = open("example-orders.xlsx");
    expect(file.tables.map((table) => table.name)).toEqual(["Orders", "Notes"]);
    const orders = file.tables[0]!;
    expect(orders.rows).toHaveLength(40);
    expect(orders.columns.find((column) => column.name === "Date")?.type).toBe("date");
    expect(orders.rows.map((row) => row[5])).toEqual(csvLines.map((line) => Number(line[5])));
    expect(orders.rows.map((row) => row[6])).toEqual(csvLines.map((line) => line[6]));
    expect(file.notes).toContain("Formulas are read as the values Excel last saved with them.");
  });

  it("reads Word: headings, paragraphs and tables", () => {
    const file = open("example-plan.docx");
    const text = file.sections.map((section) => section.text).join("\n");
    expect(text).toContain("The total budget is 40,000 euros");
    expect(file.sections.some((section) => section.label.includes("Budget"))).toBe(true);
    expect(file.tables[0]?.rows).toEqual([
      ["Tea", 3.5],
      ["Coffee", 4.25],
      ["Cocoa", 5.1],
    ]);
  });

  it("reads PowerPoint slides in order, with tables", () => {
    const file = open("example-slides.pptx");
    expect(file.sections.map((section) => section.label)).toEqual(["Slide 1", "Slide 2", "Slide 3"]);
    expect(file.sections[1]!.text).toContain("Orders grew in the North region.");
    expect(file.tables[0]?.columns.map((column) => column.name)).toEqual(["Region", "Orders"]);
  });

  it("reads text files in parts", () => {
    const file = open("example-notes.txt");
    expect(file.sections.map((section) => section.text).join("\n")).toContain("The pond in the east garden is 14 metres across.");
  });
});

describe("numbers", () => {
  it("parses numbers in common forms, and dates", () => {
    expect(parseNumber("1,234.56")).toBe(1234.56);
    expect(parseNumber("1.234,56", ",")).toBe(1234.56);
    expect(parseNumber("$1,200")).toBe(1200);
    expect(parseNumber("(300)")).toBe(-300);
    expect(parseNumber("−4")).toBe(-4);
    expect(parseNumber("12%")).toBe(12);
    expect(parseNumber("Rp 15.000", ",")).toBe(15000);
    expect(parseNumber("ORD-001")).toBeNull();
    expect(parseNumber("1,23,4")).toBeNull();
    expect(parseDate("2026/3/5")).toBe("2026-03-05");
    expect(excelDate(46023)).toBe("2026-01-01");
    expect(columnIndex("AB12")).toBe(27);
  });

  it("detects the header row and the column types", () => {
    const table = buildTable("t", [
      ["Name", "Score"],
      ["A", "1.234,5"],
      ["B", "2,5"],
    ])!;
    expect(table.columns).toEqual([
      { name: "Name", type: "text" },
      { name: "Score", type: "number" },
    ]);
    expect(table.rows).toEqual([
      ["A", 1234.5],
      ["B", 2.5],
    ]);
    expect(buildTable("t", [["1", "2"], ["3", "4"]])!.columns.map((column) => column.name)).toEqual(["Column 1", "Column 2"]);
  });

  const table = (): Table => open("example-orders.csv").tables[0]!;
  const independentSum = (rows: string[][]) => rows.reduce((sum, line) => sum + Number(line[5]), 0);

  it("computes a filtered sum exactly like an independent count", () => {
    const north = csvLines.filter((line) => line[1] === "North");
    const result = runQuery(table(), { kind: "aggregate", filters: [{ column: "Region", op: "=", value: "north" }], aggregate: { fn: "sum", column: "Amount" } });
    expect(result.value).toBe(independentSum(north));
    expect(result.rowsUsed).toBe(north.length);
    expect(result.formula).toBe('SUM(Amount) WHERE Region = "north"');
  });

  it("groups, sorts, limits and shares", () => {
    const result = runQuery(table(), { kind: "group", by: "Region", aggregate: { fn: "sum", column: "Amount" }, sort: "desc", share: true });
    const expected = ["North", "South", "East", "West"].map((region) => [region, independentSum(csvLines.filter((line) => line[1] === region))] as const).sort((a, b) => b[1] - a[1]);
    expect(result.table.rows.map((row) => [row[0], row[1]])).toEqual(expected);
    const total = expected.reduce((sum, [, value]) => sum + value, 0);
    expect(result.table.rows.reduce((sum, row) => sum + (row[2] as number), 0)).toBeCloseTo(100, 10);
    expect(result.table.rows[0]![2]).toBe((expected[0]![1] / total) * 100);
  });

  it("averages, counts, takes medians, pivots and compares columns", () => {
    const t = table();
    expect(runQuery(t, { kind: "aggregate", aggregate: { fn: "count" } }).value).toBe(40);
    expect(runQuery(t, { kind: "aggregate", aggregate: { fn: "mean", column: "Quantity" } }).value).toBe(csvLines.reduce((sum, line) => sum + Number(line[3]), 0) / 40);
    const quantities = csvLines.map((line) => Number(line[3])).sort((a, b) => a - b);
    expect(runQuery(t, { kind: "aggregate", aggregate: { fn: "median", column: "Quantity" } }).value).toBe((quantities[19]! + quantities[20]!) / 2);
    const pivot = runQuery(t, { kind: "pivot", rows: "Region", columns: "Product", aggregate: { fn: "count" } });
    expect(pivot.table.rows.reduce((sum, row) => sum + row.slice(1).reduce<number>((acc, cell) => acc + ((cell as number) ?? 0), 0), 0)).toBe(40);
    const compare = runQuery(t, { kind: "compare", a: "Unit price", b: "Amount", mode: "ratio", label: "Order ID" });
    expect(compare.table.rows[0]![3]).toBe(Number(csvLines[0]![5]) / Number(csvLines[0]![4]));
    const dated = runQuery(t, { kind: "rows", filters: [{ column: "Date", op: ">=", value: "2026-03-01" }], columns: ["Order ID"], sort: { column: "Amount", dir: "desc" }, limit: 3 });
    expect(dated.table.rows).toHaveLength(3);
  });

  it("refuses operations on columns that do not exist or do not hold numbers", () => {
    const t = table();
    expect(validateQuery(t, { kind: "aggregate", aggregate: { fn: "sum", column: "Profit" } })).toEqual({ error: "The calculation names a column that does not exist." });
    expect(validateQuery(t, { kind: "drop-table" })).toEqual({ error: "That kind of calculation is not supported." });
    expect(() => runQuery(t, { kind: "aggregate", aggregate: { fn: "sum", column: "Region" } })).toThrow(/not a number column/);
    expect(formatNumber(1234.56789)).toBe("1,234.5679");
  });
});

describe("csv, xlsx, charts and diffs", () => {
  it("writes CSV that reads back the same", () => {
    const text = toCsv(["Name", "Note"], [["A, B", 'say "hi"'], [null, 1.5]]);
    expect(parseCsv(text)).toEqual([["Name", "Note"], ["A, B", 'say "hi"'], ["", "1.5"], [""]].slice(0, 3));
    expect(detectDelimiter("a;b;c\n1;2;3")).toBe(";");
  });

  it("writes an .xlsx that Excel tooling (exceljs) and File Lab both read back", async () => {
    const data = toXlsx("Result", ["Region", "Total"], [["North", 101.25], ["South", 7]]);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
    const sheet = workbook.getWorksheet("Result")!;
    expect(sheet.getRow(2).values).toEqual([undefined, "North", 101.25]);
    const reread = parseNonPdf("result.xlsx", data);
    expect(reread.ok && reread.file.tables[0]!.rows).toEqual([["North", 101.25], ["South", 7]]);
  });

  it("draws a chart only from computed values", () => {
    const result = runQuery(table(), { kind: "group", by: "Region", aggregate: { fn: "sum", column: "Amount" } });
    const spec = chartFor(result.table)!;
    expect(spec.kind).toBe("bar");
    const svg = chartSvg(spec, "Amount by region");
    expect(svg.match(/<rect data-value=/g)).toHaveLength(4);
    expect(svg).toContain(`data-value="${result.table.rows[0]![1]}"`);
  });

  it("finds changed lines and changed numbers between two documents", () => {
    const changes = diffLines(documentLines(open("example-plan.docx")), documentLines(open("example-plan-v2.docx")));
    expect(changes.filter((change) => change.type === "removed").map((change) => change.text)).toEqual([
      "The total budget is 40,000 euros, including furniture and the first month of rent.",
      "The café opens on 1 May 2026. Building work takes six weeks before that.",
    ]);
    expect(numberChanges(changes).map((change) => `${change.before}→${change.after}`)).toEqual(["40,000→45,000", "1→15"]);
  });

  it("finds changed cells and new rows between two tables", () => {
    const diff = diffTables(open("example-orders.csv").tables[0]!, open("example-orders-v2.csv").tables[0]!);
    expect(diff.changed.map((change) => `${change.key}/${change.column}`)).toEqual(["ORD-005/Amount", "ORD-010/Amount", "ORD-021/Quantity"]);
    expect(diff.onlyInB).toEqual(["ORD-041"]);
    expect(diff.onlyInA).toEqual([]);
  });
});

function table(): Table {
  return open("example-orders.csv").tables[0]!;
}

describe("place citations in answers about a file", () => {
  const labels = ["Page 1", "Page 2", "Part 3: Budget", "Sheet “Orders”"];
  it("turns cited parts into citations and keeps the text around them", async () => {
    const { splitCitations } = await import("@nythra/shared");
    expect(splitCitations("The sunflower was 3.2 metres [Page 2].", labels)).toEqual([
      { kind: "text", text: "The sunflower was 3.2 metres " },
      { kind: "cite", label: "Page 2", known: true },
      { kind: "text", text: "." },
    ]);
  });
  it("matches a part by its number alone, and quotes either way", async () => {
    const { splitCitations } = await import("@nythra/shared");
    expect(splitCitations("[Part 3] and [Sheet \"Orders\"]", labels).filter((piece) => piece.kind === "cite")).toEqual([
      { kind: "cite", label: "Part 3: Budget", known: true },
      { kind: "cite", label: "Sheet “Orders”", known: true },
    ]);
  });
  it("marks a cited page that was never attached", async () => {
    const { splitCitations } = await import("@nythra/shared");
    expect(splitCitations("See [Page 9].", labels)[1]).toEqual({ kind: "cite", label: "Page 9", known: false });
  });
  it("leaves ordinary brackets, links and answers without attachments alone", async () => {
    const { splitCitations } = await import("@nythra/shared");
    expect(splitCitations("An array [1, 2] and [Page 2](https://example.com)", labels)).toEqual([{ kind: "text", text: "An array [1, 2] and [Page 2](https://example.com)" }]);
    expect(splitCitations("[Page 2]", [])).toEqual([{ kind: "text", text: "[Page 2]" }]);
  });
});
