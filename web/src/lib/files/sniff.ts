import { unzipSync } from "fflate";
import type { FileKind } from "./types";

/** Largest file File Lab opens (same number as LIMITS.maxFileBytes). */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const EXTENSIONS: Record<string, FileKind> = {
  pdf: "pdf",
  docx: "docx",
  xlsx: "xlsx",
  pptx: "pptx",
  csv: "csv",
  tsv: "csv",
  txt: "txt",
  md: "txt",
};

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Names of the entries in a ZIP file, without unpacking them; null if it is not a readable ZIP. */
export function zipEntryNames(bytes: Uint8Array): string[] | null {
  const names: string[] = [];
  try {
    unzipSync(bytes, {
      filter: (file) => {
        names.push(file.name);
        return false;
      },
    });
    return names;
  } catch {
    return null;
  }
}

function looksLikeText(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 64 * 1024));
  if (sample.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(sample.length === bytes.length ? sample : sample.subarray(0, sample.length - 4));
    return true;
  } catch {
    return false;
  }
}

/** What the content really is, judged from its bytes. */
export function contentKind(bytes: Uint8Array): FileKind | "zip" | "unknown" {
  if (bytes.length >= 5 && String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-") return "pdf";
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const names = zipEntryNames(bytes);
    if (!names || !names.includes("[Content_Types].xml")) return "zip";
    if (names.includes("word/document.xml")) return "docx";
    if (names.includes("xl/workbook.xml")) return "xlsx";
    if (names.includes("ppt/presentation.xml")) return "pptx";
    return "zip";
  }
  if (looksLikeText(bytes)) return "txt";
  return "unknown";
}

/**
 * Checks size, extension and content together. A file whose content does not match its
 * extension is refused, so a renamed file cannot pass as something else.
 */
export function checkFile(name: string, bytes: Uint8Array): { ok: true; kind: FileKind } | { ok: false; error: string } {
  if (bytes.length === 0) return { ok: false, error: "This file is empty." };
  if (bytes.length > MAX_FILE_BYTES) return { ok: false, error: "This file is larger than 10 MB, the most File Lab opens." };
  const extension = extensionOf(name);
  const claimed = EXTENSIONS[extension];
  if (!claimed) {
    return { ok: false, error: `File Lab opens PDF, Word (.docx), Excel (.xlsx), CSV, PowerPoint (.pptx) and text files${extension ? `, not .${extension}` : ""}.` };
  }
  const actual = contentKind(bytes);
  // CSV and text files are both plain text inside.
  const matches = actual === claimed || (actual === "txt" && claimed === "csv");
  if (!matches) {
    const what = actual === "unknown" || actual === "zip" ? "something else" : `a ${actual.toUpperCase()} file`;
    return { ok: false, error: `This file is named .${extension}, but its content is ${what}. It was not opened.` };
  }
  return { ok: true, kind: claimed };
}
