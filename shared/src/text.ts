/**
 * Text helpers shared by the API (research evidence) and the web app (File Lab passages):
 * normalizing, word tokens with positions, key words, numbers, paragraphs and passage selection.
 * Pure functions.
 */

const STOPWORDS = new Set(
  "a an and are as at be been but by can could did do does for from had has have how in into is it its of on or that the their them then there these they this those to was were what when where which who why will with would about after also any been before between both each more most other over some such than through under very while your you our we not no yes".split(
    " ",
  ),
);

/** Lowercase, unified quotes and dashes, single spaces. */
export function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”«»„]/g, '"')
    .replace(/[‐‑‒–—―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export type TokenSpan = { token: string; start: number; end: number };

/** Words for matching (letters and digits), with where each one is in the original text. */
export function tokenSpans(text: string): TokenSpan[] {
  const spans: TokenSpan[] = [];
  for (const match of text.matchAll(/(?:[\p{L}\p{N}\p{M}.%'‘’ʼ`´]|(?<=\d),(?=\d))+/gu)) {
    const token = normalize(match[0])
      .replace(/(\d),(\d)/g, "$1$2")
      .replace(/^[.']+|[.']+$/g, "");
    if (token) spans.push({ token, start: match.index, end: match.index + match[0].length });
  }
  return spans;
}

/** Words for matching: letters and digits only. */
export function tokens(text: string): string[] {
  return tokenSpans(text).map((span) => span.token);
}

/** Content words: not stopwords, at least 4 characters (or a number). */
export function keyWords(text: string): string[] {
  return [...new Set(tokens(text).filter((token) => /\d/.test(token) || (token.length >= 4 && !STOPWORDS.has(token))))];
}

/** Numbers in a text, normalized ("1,200" → "1200", "3.5%" → "3.5"). */
export function numbersIn(text: string): string[] {
  return [...new Set((normalize(text).match(/\d+(?:[.,]\d+)*/g) ?? []).map((number) => number.replace(/,(?=\d{3}\b)/g, "").replace(/,/g, ".")))];
}

export type SourceText = { id: number; title: string; text: string };
export type Passage = { source: number; text: string };

/** Splits text into paragraphs of a useful size (short lines are joined). */
export function paragraphs(text: string, target = 700): string[] {
  const out: string[] = [];
  let current = "";
  for (const line of text.split(/\n+/).map((part) => part.trim()).filter(Boolean)) {
    if (current && current.length + line.length + 1 > target) {
      out.push(current);
      current = "";
    }
    current = current ? `${current} ${line}` : line;
    while (current.length > target * 1.6) {
      const cut = current.lastIndexOf(". ", target) > target / 2 ? current.lastIndexOf(". ", target) + 1 : target;
      out.push(current.slice(0, cut).trim());
      current = current.slice(cut).trim();
    }
  }
  if (current) out.push(current);
  return out;
}

/**
 * The passages that best match the question, within a character budget: up to `perSource`
 * per source, every source that has a matching passage gets at least one.
 */
export function selectPassages(sources: SourceText[], questions: string[], budget = 14_000, perSource = 3): Passage[] {
  const terms = new Set(questions.flatMap((question) => keyWords(question)));
  const scored = sources.flatMap((source) =>
    paragraphs(source.text).map((text, order) => {
      const words = tokens(text);
      const unique = new Set(words);
      let score = 0;
      for (const term of terms) if (unique.has(term)) score += 1;
      return { source: source.id, text, order, score: score / Math.sqrt(Math.max(words.length, 30) / 30) };
    }),
  );
  const chosen: typeof scored = [];
  let used = 0;
  const take = (item: (typeof scored)[number]) => {
    if (used + item.text.length > budget) return;
    chosen.push(item);
    used += item.text.length;
  };
  // First the best passage of each source, then the best of the rest.
  for (const source of sources) {
    const best = scored.filter((item) => item.source === source.id && item.score > 0).sort((a, b) => b.score - a.score)[0];
    if (best) take(best);
  }
  for (const item of [...scored].sort((a, b) => b.score - a.score)) {
    if (item.score <= 0 || chosen.includes(item)) continue;
    if (chosen.filter((other) => other.source === item.source).length >= perSource) continue;
    take(item);
  }
  // Each source's passages in reading order.
  return chosen
    .sort((a, b) => a.source - b.source || a.order - b.order)
    .map((item) => ({ source: item.source, text: item.text }));
}
