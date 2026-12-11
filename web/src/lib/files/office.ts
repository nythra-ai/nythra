import { unzipSync } from "fflate";
import { buildTable } from "./table";
import type { Cell, ParsedFile, Section, Table } from "./types";
import { attribute, bytesToText, decodeEntities, elements } from "./xml";

/** Reading Word, PowerPoint and Excel files (Office Open XML) in the browser. Pure. */

function unzip(bytes: Uint8Array, wanted: (name: string) => boolean): Record<string, string> {
  const files = unzipSync(bytes, { filter: (file) => wanted(file.name) });
  return Object.fromEntries(Object.entries(files).map(([name, data]) => [name, bytesToText(data)]));
}

/** Text of one Word paragraph: its runs, tabs and line breaks. */
function paragraphText(xml: string): string {
  let text = "";
  for (const match of xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g)) {
    if (match[1] !== undefined) text += decodeEntities(match[1]);
    else text += match[0].startsWith("<w:tab") ? "\t" : "\n";
  }
  return text;
}

/** Splits a list of paragraphs into readable parts, at headings or about every 1,500 characters. */
function group(paragraphs: { text: string; heading: boolean }[], label: (index: number, heading: string | null) => string): Section[] {
  const sections: Section[] = [];
  let current: { heading: string | null; lines: string[]; size: number } = { heading: null, lines: [], size: 0 };
  const flush = () => {
    if (current.lines.length) sections.push({ label: label(sections.length + 1, current.heading), text: current.lines.join("\n") });
  };
  for (const paragraph of paragraphs) {
    if (!paragraph.text.trim()) continue;
    if ((paragraph.heading && current.lines.length) || current.size > 1500) {
      flush();
      current = { heading: null, lines: [], size: 0 };
    }
    if (paragraph.heading && !current.lines.length) current.heading = paragraph.text.trim();
    current.lines.push(paragraph.text);
    current.size += paragraph.text.length;
  }
  flush();
  return sections;
}

export function parseDocx(name: string, bytes: Uint8Array): ParsedFile {
  const files = unzip(bytes, (entry) => entry === "word/document.xml");
  const xml = files["word/document.xml"] ?? "";
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? xml;
  const tables: Table[] = [];
  const paragraphs: { text: string; heading: boolean }[] = [];
  // Top-level blocks in order: tables and paragraphs.
  for (const block of body.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p(?=[\s>])[\s\S]*?<\/w:p>/g)) {
    const chunk = block[0];
    if (chunk.startsWith("<w:tbl>")) {
      const matrix: Cell[][] = elements(chunk, "w:tr").map((row) =>
        elements(row.inner, "w:tc").map((cell) => elements(cell.inner, "w:p").map((p) => paragraphText(p.inner)).join("\n").trim()),
      );
      const table = buildTable(`Table ${tables.length + 1}`, matrix);
      if (table) tables.push(table);
      paragraphs.push({ text: matrix.map((row) => row.join("\t")).join("\n"), heading: false });
    } else {
      const style = /<w:pStyle w:val="([^"]+)"/.exec(chunk)?.[1] ?? "";
      paragraphs.push({ text: paragraphText(chunk), heading: /^(heading|title)/i.test(style) });
    }
  }
  const sections = group(paragraphs, (index, heading) => (heading ? `Part ${index}: ${heading.slice(0, 60)}` : `Part ${index}`));
  const notes: string[] = [];
  if (/<w:drawing|<w:pict/.test(xml)) notes.push("Pictures in the document are not read.");
  return { kind: "docx", name, size: bytes.length, sections, tables, notes };
}

export function parsePptx(name: string, bytes: Uint8Array): ParsedFile {
  const files = unzip(bytes, (entry) => entry === "ppt/presentation.xml" || entry === "ppt/_rels/presentation.xml.rels" || /^ppt\/slides\/slide\d+\.xml$/.test(entry));
  // Slide order comes from the presentation, not from file names.
  const rels = new Map(
    elements(files["ppt/_rels/presentation.xml.rels"] ?? "", "Relationship").map((rel) => [attribute(rel.tag, "Id") ?? "", attribute(rel.tag, "Target") ?? ""]),
  );
  const order = elements(files["ppt/presentation.xml"] ?? "", "p:sldId")
    .map((slide) => rels.get(attribute(slide.tag, "r:id") ?? "") ?? "")
    .filter(Boolean)
    .map((target) => `ppt/${target.replace(/^\.?\//, "").replace(/^\.\.\//, "")}`);
  const slides = order.length ? order : Object.keys(files).filter((entry) => /^ppt\/slides\/slide\d+\.xml$/.test(entry)).sort((a, b) => Number(/\d+/.exec(a.slice(16))?.[0]) - Number(/\d+/.exec(b.slice(16))?.[0]));
  const sections: Section[] = [];
  const tables: Table[] = [];
  slides.forEach((path, index) => {
    const xml = files[path] ?? "";
    const lines = elements(xml, "a:p")
      .map((paragraph) => [...paragraph.inner.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((run) => decodeEntities(run[1]!)).join(""))
      .filter((line) => line.trim());
    if (lines.length) sections.push({ label: `Slide ${index + 1}`, text: lines.join("\n") });
    for (const tbl of elements(xml, "a:tbl")) {
      const matrix: Cell[][] = elements(tbl.inner, "a:tr").map((row) =>
        elements(row.inner, "a:tc").map((cell) => [...cell.inner.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((run) => decodeEntities(run[1]!)).join(" ").trim()),
      );
      const table = buildTable(`Slide ${index + 1} table`, matrix);
      if (table) tables.push(table);
    }
  });
  const notes = ["Speaker notes and pictures are not read."];
  return { kind: "pptx", name, size: bytes.length, sections, tables, notes };
}

/** Excel date serial (1900 system) → ISO date. */
export function excelDate(serial: number, date1904 = false): string {
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(epoch + Math.round(serial * 86400) * 1000).toISOString().slice(0, 10);
}

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

/** "B12" → 1 (zero-based column index). */
export function columnIndex(reference: string): number {
  const letters = /^[A-Z]+/.exec(reference)?.[0] ?? "A";
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

export function parseXlsx(name: string, bytes: Uint8Array): ParsedFile {
  const files = unzip(bytes, (entry) => entry === "xl/workbook.xml" || entry === "xl/_rels/workbook.xml.rels" || entry === "xl/sharedStrings.xml" || entry === "xl/styles.xml" || /^xl\/worksheets\/sheet\d+\.xml$/.test(entry));
  const workbook = files["xl/workbook.xml"] ?? "";
  const date1904 = /<workbookPr[^>]*date1904="(1|true)"/.test(workbook);
  const rels = new Map(elements(files["xl/_rels/workbook.xml.rels"] ?? "", "Relationship").map((rel) => [attribute(rel.tag, "Id") ?? "", attribute(rel.tag, "Target") ?? ""]));

  const shared = elements(files["xl/sharedStrings.xml"] ?? "", "si").map((item) =>
    [...item.inner.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((run) => decodeEntities(run[1]!)).join(""),
  );

  // Which cell styles are dates: built-in date formats, or custom formats with day/month/year codes.
  const styles = files["xl/styles.xml"] ?? "";
  const customDates = new Set(
    elements(styles, "numFmt")
      .filter((format) => /[dmy]/i.test((attribute(format.tag, "formatCode") ?? "").replace(/"[^"]*"|\[[^\]]*\]/g, "")))
      .map((format) => Number(attribute(format.tag, "numFmtId"))),
  );
  const cellXfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? "";
  const dateStyles = elements(cellXfs, "xf").map((xf) => {
    const id = Number(attribute(xf.tag, "numFmtId") ?? 0);
    return BUILTIN_DATE_FORMATS.has(id) || customDates.has(id);
  });

  const tables: Table[] = [];
  const notes: string[] = [];
  let formulas = false;
  for (const sheet of elements(workbook, "sheet")) {
    const target = rels.get(attribute(sheet.tag, "r:id") ?? "") ?? "";
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    const xml = files[path];
    if (!xml) continue;
    const matrix: Cell[][] = [];
    for (const row of elements(xml, "row")) {
      const rowIndex = Number(attribute(row.tag, "r") ?? matrix.length + 1) - 1;
      const cells: Cell[] = [];
      let next = 0;
      for (const cell of elements(row.inner, "c")) {
        const reference = attribute(cell.tag, "r");
        const index = reference ? columnIndex(reference) : next;
        next = index + 1;
        const type = attribute(cell.tag, "t") ?? "n";
        const style = Number(attribute(cell.tag, "s") ?? 0);
        if (/<f[\s>]/.test(cell.inner)) formulas = true;
        const raw = /<v>([^<]*)<\/v>/.exec(cell.inner)?.[1];
        let value: Cell = null;
        if (type === "s") value = raw === undefined ? null : (shared[Number(raw)] ?? null);
        else if (type === "inlineStr") value = [...cell.inner.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((run) => decodeEntities(run[1]!)).join("");
        else if (type === "str") value = raw === undefined ? null : decodeEntities(raw);
        else if (type === "b") value = raw === "1";
        else if (type === "e") value = null;
        else if (raw !== undefined && raw !== "") {
          const number = Number(raw);
          value = dateStyles[style] && Number.isFinite(number) ? excelDate(number, date1904) : number;
        }
        cells[index] = value;
      }
      matrix[rowIndex] = Array.from({ length: cells.length }, (_, index) => cells[index] ?? null);
    }
    const table = buildTable(attribute(sheet.tag, "name") ?? `Sheet ${tables.length + 1}`, Array.from({ length: matrix.length }, (_, index) => matrix[index] ?? []));
    if (table) tables.push(table);
  }
  if (formulas) notes.push("Formulas are read as the values Excel last saved with them.");
  const sections: Section[] = tables.map((table) => ({
    label: `Sheet “${table.name}”`,
    text: [table.columns.map((column) => column.name).join("\t"), ...table.rows.slice(0, 200).map((row) => row.map((cell) => (cell === null ? "" : String(cell))).join("\t"))].join("\n"),
  }));
  return { kind: "xlsx", name, size: bytes.length, sections, tables, notes };
}
