/**
 * House members' Periodic Transaction Reports (PTRs), from the House Clerk's public disclosure files:
 * the yearly index (a ZIP with an XML list) and each report's PDF, both read through Nythra's server
 * and parsed here. Electronic reports have a text layer; paper reports are scans and cannot be read.
 * Members report a trade up to 45 days after it happens. Pure parts are unit tested.
 */

export type PtrFiling = { name: string; state: string; date: string; docId: string; year: number };

const tag = (block: string, name: string) => (new RegExp(`<${name}>([^<]*)</${name}>`).exec(block)?.[1] ?? "").trim();

const decodeXml = (text: string) => text.replace(/&amp;/g, "&").replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");

/** Every PTR (filing type P) in the yearly index, newest first. */
export function parseHouseIndex(xml: string): PtrFiling[] {
  const filings: PtrFiling[] = [];
  for (const match of xml.matchAll(/<Member>([\s\S]*?)<\/Member>/g)) {
    const block = match[1]!;
    if (tag(block, "FilingType") !== "P") continue;
    const [month, day, year] = tag(block, "FilingDate").split("/").map(Number);
    const docId = tag(block, "DocID");
    if (!docId || !year) continue;
    const name = decodeXml([tag(block, "Prefix"), tag(block, "First"), tag(block, "Last"), tag(block, "Suffix")].filter(Boolean).join(" "));
    filings.push({
      name,
      state: tag(block, "StateDst"),
      date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      docId,
      year: Number(tag(block, "Year")) || year,
    });
  }
  return filings.sort((a, b) => b.date.localeCompare(a.date));
}

/** Filings whose member name contains every word typed. */
export function searchFilings(filings: PtrFiling[], query: string): PtrFiling[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return filings;
  return filings.filter((filing) => words.every((word) => filing.name.toLowerCase().includes(word) || filing.state.toLowerCase() === word));
}

export type PtrTransaction = {
  owner: string | null;
  asset: string;
  ticker: string | null;
  assetType: string;
  type: "Purchase" | "Sale" | "Partial sale" | "Exchange";
  date: string;
  notified: string;
  amount: string;
};

const TYPES: Record<string, PtrTransaction["type"]> = { P: "Purchase", S: "Sale", "S (partial)": "Partial sale", E: "Exchange" };

const OWNERS: Record<string, string> = { SP: "Spouse", JT: "Joint", DC: "Dependent child" };

const isoDate = (us: string) => {
  const [month, day, year] = us.split("/");
  return `${year}-${month!.padStart(2, "0")}-${day!.padStart(2, "0")}`;
};

/**
 * Transactions from a PTR's text, where cells on one line are separated by " | " (see pdfCells).
 * Each row reads: [owner] asset (TICKER) [type code] transaction-type date notification-date amount.
 */
export function parsePtr(text: string): { member: string | null; transactions: PtrTransaction[] } {
  const flat = text.replace(/\s*\n\s*/g, " ");
  const member = /Name:\s*[|\s]*([^|]+?)\s*\|/.exec(flat)?.[1]?.trim() ?? null;
  const transactions: PtrTransaction[] = [];
  const row = /(?:^|\||\s)\s*([^|]*?)\s*\[([A-Z]{2,3})\][|\s]*(S \(partial\)|P|S|E)\s*[|\s]*(\d{1,2}\/\d{1,2}\/\d{4})\s*[|\s]*(\d{1,2}\/\d{1,2}\/\d{4})\s*[|\s]*(\$[\d,]+\s*-\s*\$[\d,]+|Over \$[\d,]+|\$[\d,]+)/g;
  for (const match of flat.matchAll(row)) {
    const asset = match[1]!.replace(/\s+/g, " ").trim();
    if (!asset) continue;
    const before = flat.slice(Math.max(0, match.index! - 12), match.index! + 1);
    const owner = /(SP|JT|DC)\s*[|\s]*\|?$/.exec(before)?.[1] ?? null;
    const tickers = [...asset.matchAll(/\(([A-Z][A-Z0-9.-]{0,6})\)/g)].map((found) => found[1]!);
    transactions.push({
      owner: owner ? OWNERS[owner]! : null,
      asset,
      ticker: tickers.at(-1) ?? null,
      assetType: match[2]!,
      type: TYPES[match[3]!]!,
      date: isoDate(match[4]!),
      notified: isoDate(match[5]!),
      amount: match[6]!.replace(/\s+/g, " "),
    });
  }
  return { member, transactions };
}

export const ptrPdfUrl = (filing: Pick<PtrFiling, "year" | "docId">) => `https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/${filing.year}/${filing.docId}.pdf`;

/** The index XML inside the Clerk's yearly ZIP. */
export async function unzipIndex(bytes: Uint8Array): Promise<string | null> {
  const { unzipSync } = await import("fflate");
  const files = unzipSync(bytes, { filter: (file) => /\.xml$/i.test(file.name) });
  const xml = Object.values(files)[0];
  return xml ? new TextDecoder("utf-8").decode(xml).replace(/^﻿/, "") : null;
}

/** A PDF's text with " | " between cells on a line and a new line between lines. Null if it has no text layer (a scan). */
export async function pdfCells(bytes: Uint8Array): Promise<string | null> {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerPort) {
    pdfjs.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  }
  const task = pdfjs.getDocument({ data: bytes.slice(), disableFontFace: true });
  const document = await task.promise;
  let text = "";
  for (let number = 1; number <= document.numPages; number++) {
    const content = await (await document.getPage(number)).getTextContent();
    let lastY: number | null = null;
    for (const item of content.items) {
      if (!("str" in item)) continue;
      const y = item.transform[5] as number;
      if (lastY !== null) text += Math.abs(y - lastY) > 2 ? "\n" : " | ";
      text += item.str;
      lastY = y;
    }
    text += "\n";
  }
  await task.destroy();
  return text.replace(/\s/g, "").length < 20 ? null : text;
}
