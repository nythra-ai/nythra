/**
 * Small XML helpers for the Office formats (DOCX, XLSX, PPTX). Office XML is regular and
 * machine-written, so targeted patterns are enough, and they work inside a Web Worker
 * (which has no DOMParser).
 */

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, code: string) => {
    const lower = code.toLowerCase();
    if (lower === "amp") return "&";
    if (lower === "lt") return "<";
    if (lower === "gt") return ">";
    if (lower === "quot") return '"';
    if (lower === "apos") return "'";
    const value = lower.startsWith("#x") ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
    return Number.isFinite(value) ? String.fromCodePoint(value) : match;
  });
}

/** An attribute of an opening tag ("r:id", "name"…). */
export function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name.replace(":", "\\:")}="([^"]*)"`).exec(tag);
  return match ? decodeEntities(match[1]!) : null;
}

/** Every element `<prefix:name …>…</prefix:name>` (not nested in itself), with its opening tag and inner XML. */
export function elements(xml: string, name: string): { tag: string; inner: string }[] {
  const pattern = new RegExp(`<${name}(?=[\\s>/])([^>]*?)(?:/>|>([\\s\\S]*?)</${name}>)`, "g");
  return [...xml.matchAll(pattern)].map((match) => ({ tag: `<${name}${match[1] ?? ""}>`, inner: match[2] ?? "" }));
}

export function bytesToText(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}
