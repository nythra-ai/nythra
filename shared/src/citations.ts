/**
 * Place citations in answers about a file: "[Page 14]", "[Slide 3]", "[Part 2]", "[Sheet “Orders”]".
 * The chat asks the model to cite the label of the attached part it used; the app turns each one into
 * a button that shows that part, and marks citations of places that were never sent. Pure.
 */
import { normalize } from "./text";

export type CitePiece = { kind: "text"; text: string } | { kind: "cite"; label: string; known: boolean };

/** A bracketed place: Page, Slide, Part, Sheet or Section, then up to 80 characters. */
const PLACE = /\[((?:Page|Slide|Part|Sheet|Section)\b[^[\]\n]{0,80})\]/g;

const key = (label: string) => normalize(label).replace(/["']/g, "");

/** The attached label a citation points to, or null. "[Part 2]" also matches "Part 2: Budget". */
export function matchCitation(citation: string, labels: string[]): string | null {
  const wanted = key(citation);
  for (const label of labels) {
    const have = key(label);
    if (have === wanted || have.startsWith(`${wanted}:`)) return label;
  }
  return null;
}

/** Splits text into plain runs and place citations. Without labels, nothing is treated as a citation. */
export function splitCitations(text: string, labels: string[]): CitePiece[] {
  if (!labels.length) return [{ kind: "text", text }];
  const pieces: CitePiece[] = [];
  let last = 0;
  for (const match of text.matchAll(PLACE)) {
    const start = match.index;
    // "[Page 2](https://…)" is a Markdown link, not a citation; links are handled before this runs anyway.
    if (text[start + match[0].length] === "(") continue;
    if (start > last) pieces.push({ kind: "text", text: text.slice(last, start) });
    const found = matchCitation(match[1]!.trim(), labels);
    pieces.push({ kind: "cite", label: found ?? match[1]!.trim(), known: Boolean(found) });
    last = start + match[0].length;
  }
  if (last < text.length) pieces.push({ kind: "text", text: text.slice(last) });
  return pieces;
}
