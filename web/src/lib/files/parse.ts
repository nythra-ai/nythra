import { parseCsv } from "./csv";
import { parseDocx, parsePptx, parseXlsx } from "./office";
import { checkFile } from "./sniff";
import { buildTable } from "./table";
import type { ParseResult, ParsedFile } from "./types";

/** Opens every kind except PDF (which needs pdf.js on the page). Pure; runs in the Web Worker. */
export function parseNonPdf(name: string, bytes: Uint8Array): ParseResult {
  const check = checkFile(name, bytes);
  if (!check.ok) return check;
  try {
    let file: ParsedFile;
    switch (check.kind) {
      case "docx":
        file = parseDocx(name, bytes);
        break;
      case "pptx":
        file = parsePptx(name, bytes);
        break;
      case "xlsx":
        file = parseXlsx(name, bytes);
        break;
      case "csv": {
        const text = new TextDecoder("utf-8").decode(bytes);
        const table = buildTable(name.replace(/\.[^.]+$/, ""), parseCsv(text));
        file = {
          kind: "csv",
          name,
          size: bytes.length,
          tables: table ? [table] : [],
          sections: [{ label: "Table", text: text.slice(0, 200_000) }],
          notes: [],
        };
        break;
      }
      case "txt": {
        const text = new TextDecoder("utf-8").decode(bytes).replace(/\r\n/g, "\n");
        const blocks = text.split(/\n{2,}/);
        const sections: ParsedFile["sections"] = [];
        let current = "";
        for (const block of blocks) {
          if (current && current.length + block.length > 1500) {
            sections.push({ label: `Part ${sections.length + 1}`, text: current });
            current = "";
          }
          current = current ? `${current}\n\n${block}` : block;
        }
        if (current.trim()) sections.push({ label: `Part ${sections.length + 1}`, text: current });
        file = { kind: "txt", name, size: bytes.length, tables: [], sections, notes: [] };
        break;
      }
      case "pdf":
        return { ok: false, error: "PDF files are read on the page." };
    }
    if (!file.sections.length && !file.tables.length) return { ok: false, error: "No text or table could be found in this file." };
    return { ok: true, file };
  } catch {
    return { ok: false, error: "This file could not be read. It may be damaged or protected." };
  }
}
