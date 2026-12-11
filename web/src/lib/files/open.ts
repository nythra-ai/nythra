import { checkFile } from "./sniff";
import type { ParseResult, Section } from "./types";

/**
 * Opens a file in the browser: PDFs with pdf.js (its own worker), everything else in File Lab's
 * parser worker. Nothing is uploaded.
 */

let parser: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, (result: ParseResult) => void>();

function parserWorker(): Worker {
  if (!parser) {
    parser = new Worker(new URL("./parser.worker.ts", import.meta.url), { type: "module" });
    parser.onmessage = (event: MessageEvent<{ id: number; result: ParseResult }>) => {
      waiting.get(event.data.id)?.(event.data.result);
      waiting.delete(event.data.id);
    };
  }
  return parser;
}

async function readPdf(name: string, bytes: Uint8Array): Promise<ParseResult> {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerPort) {
    pdfjs.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  }
  const task = pdfjs.getDocument({ data: bytes.slice(), disableFontFace: true });
  let document;
  try {
    document = await task.promise;
  } catch (error) {
    const message = error instanceof Error && /password/i.test(error.message) ? "This PDF is protected with a password." : "This PDF could not be read. It may be damaged.";
    return { ok: false, error: message };
  }
  const sections: Section[] = [];
  let characters = 0;
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const content = await page.getTextContent();
    let text = "";
    for (const item of content.items) {
      if (!("str" in item)) continue;
      text += item.str + (item.hasEOL ? "\n" : " ");
    }
    text = text.replace(/[ \t]+\n/g, "\n").replace(/[ \t]{2,}/g, " ").trim();
    characters += text.replace(/\s/g, "").length;
    if (text) sections.push({ label: `Page ${number}`, text });
  }
  const pages = document.numPages;
  await task.destroy();
  if (characters < 20) {
    return {
      ok: false,
      error: `This PDF has no text layer (${pages} page${pages === 1 ? "" : "s"} of images, probably a scan). Reading scanned PDFs is not supported yet.`,
    };
  }
  return { ok: true, file: { kind: "pdf", name, size: bytes.length, sections, tables: [], notes: ["Pictures and charts inside the PDF are not read."] } };
}

/** Parses bytes already checked with checkFile(). */
export async function parseBytes(name: string, bytes: Uint8Array): Promise<ParseResult> {
  const check = checkFile(name, bytes);
  if (!check.ok) return check;
  if (check.kind === "pdf") return readPdf(name, bytes);
  const id = nextId++;
  return new Promise<ParseResult>((resolve) => {
    waiting.set(id, resolve);
    const copy = bytes.slice().buffer;
    parserWorker().postMessage({ id, name, bytes: copy }, [copy]);
  });
}
