/**
 * The token saver: makes material smaller before a model reads it, without rewording anything.
 * It only removes: repeated lines, lines with no words (separators, table rules), short page
 * furniture ("Share", "Subscribe", "Skip to content"…), link addresses inside Markdown links, long
 * bare URLs, and passages that repeat an earlier one almost word for word. Every word that is kept is
 * kept exactly, so quotes taken from compacted text still match the original page. Pure.
 */
import { tokens } from "./text";
import type { Passage } from "./text";

/** Short lines that are page furniture, not content (only when the whole line is this). */
const FURNITURE =
  /^(?:share(?: this)?(?: on \w+)?|tweet|print|email|copy link|subscribe(?: now)?|sign up|sign in|log in|register|menu|search|close|back to top|skip to (?:main )?content|read more|see more|load more|show more|advertisement|sponsored|related(?: articles| posts| stories)?|follow us(?: on \w+)?|accept(?: all)?(?: cookies)?|reject all|cookie settings|manage cookies|we use cookies[^.]{0,60}\.?|all rights reserved\.?|©\s*\d{4}.{0,60}|next|previous|home)$/i;

/** Markdown link → its text; image → its alt text. */
const MD_LINK = /!?\[([^\]\n]{0,200})\]\((?:[^()\s]|\([^()\s]*\))+(?:\s+"[^"\n]*")?\)/g;
const LONG_URL = /\bhttps?:\/\/([^\s/)]+)(\/[^\s)]{40,})/g;

/**
 * `web: true` (pages read from the web) also drops repeated lines and page furniture. Files and
 * attachments keep every line with words in it: a repeated row in a table is data.
 */
export function compactText(text: string, options: { web?: boolean } = {}): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw
      .replace(MD_LINK, (_, label: string) => label)
      .replace(LONG_URL, (_, host: string) => `https://${host}/…`)
      .replace(/[ \t ]+/g, " ")
      .trim();
    if (!line) continue;
    // No letters or digits: a rule, a bullet, a table border.
    if (!/[\p{L}\p{N}]/u.test(line)) continue;
    if (!options.web) {
      out.push(line);
      continue;
    }
    if (line.length <= 60 && FURNITURE.test(line.replace(/[|•·›»>\-–—*#:]+/g, " ").replace(/\s+/g, " ").trim())) continue;
    const key = line.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (key.length >= 3 && seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  return out.join("\n");
}

/** Word 3-grams of a text, for near-duplicate detection. */
function shingles(text: string): Set<string> {
  const words = tokens(text);
  const set = new Set<string>();
  for (let index = 0; index + 2 < words.length; index++) set.add(`${words[index]} ${words[index + 1]} ${words[index + 2]}`);
  return set;
}

/** Drops passages that mostly repeat one kept earlier (≥ 80% of their word triples), e.g. a syndicated article. */
export function dedupePassages<T extends Passage>(passages: T[]): T[] {
  const kept: { passage: T; grams: Set<string> }[] = [];
  for (const passage of passages) {
    const grams = shingles(passage.text);
    const repeat =
      grams.size >= 8 &&
      kept.some((other) => {
        let shared = 0;
        for (const gram of grams) if (other.grams.has(gram)) shared++;
        return shared / grams.size >= 0.8;
      });
    if (!repeat) kept.push({ passage, grams });
  }
  return kept.map((item) => item.passage);
}

/** Characters of a list of passages. */
export const passageChars = (passages: Passage[]) => passages.reduce((sum, passage) => sum + passage.text.length, 0);

/**
 * Chat history for the model: the last `keep` messages as they are; older answers and attachments
 * over `limit` characters are cut at a paragraph or sentence and marked as shortened.
 */
export function shortenOldTurns<T extends { role: "user" | "assistant"; content: string }>(turns: T[], keep = 6, limit = 1200): T[] {
  return turns.map((turn, index) => {
    if (index >= turns.length - keep || turn.content.length <= limit) return turn;
    const head = turn.content.slice(0, limit);
    const cut = Math.max(head.lastIndexOf("\n\n"), head.lastIndexOf(". "));
    const kept = (cut > limit / 2 ? head.slice(0, cut + 1) : head).trimEnd();
    return { ...turn, content: `${kept}\n\n[Shortened by Nythra's token saver: this earlier ${turn.role === "user" ? "message and its attachment" : "answer"} was longer.]` };
  });
}
