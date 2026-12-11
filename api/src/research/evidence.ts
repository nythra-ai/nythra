/**
 * Picking passages and checking claims against source text. Verification never asks a model:
 * a claim is Verified only when the words it quotes are found in a page it cites, and the
 * numbers and key words of the claim are found there too. Pure, unit tested.
 */

import { keyWords, numbersIn, tokenSpans, tokens } from "@nythra/shared";

export { keyWords, normalize, numbersIn, paragraphs, selectPassages, tokenSpans, tokens } from "@nythra/shared";
export type { Passage, SourceText, TokenSpan } from "@nythra/shared";

export type QuoteMatch = { start: number; end: number };

/**
 * Finds `quote` in `source` token by token: the same words in order, or nearly (≥ 90% of the
 * quote's words inside one window of the same length). Returns token positions in the source.
 */
export function findQuote(sourceTokens: string[], quote: string): QuoteMatch | null {
  const wanted = tokens(quote);
  if (wanted.length < 4) return null;
  const size = wanted.length;
  const firsts = new Set(wanted.slice(0, 3));
  for (let start = 0; start + Math.floor(size * 0.9) <= sourceTokens.length; start++) {
    if (!firsts.has(sourceTokens[start]!)) continue;
    const window = sourceTokens.slice(start, start + size);
    const counts = new Map<string, number>();
    for (const token of window) counts.set(token, (counts.get(token) ?? 0) + 1);
    let hits = 0;
    for (const token of wanted) {
      const left = counts.get(token) ?? 0;
      if (left > 0) {
        hits++;
        counts.set(token, left - 1);
      }
    }
    if (hits / size >= 0.9) return { start, end: Math.min(start + size, sourceTokens.length) };
  }
  return null;
}

export type ClaimInput = { text: string; sources: number[]; quote: string };
export type ClaimCheck = { verified: boolean; evidence: { source: number; excerpt: string } | null };

/**
 * Verified when, in at least one cited source: the quote is found, every number in the claim
 * appears near it, and at least a third of the claim's key words appear near it.
 */
export function checkClaim(claim: ClaimInput, sourceText: (id: number) => string | null): ClaimCheck {
  const claimNumbers = numbersIn(claim.text);
  const claimWords = keyWords(claim.text).filter((word) => !/\d/.test(word));
  for (const id of claim.sources) {
    const text = sourceText(id);
    if (!text || !claim.quote.trim()) continue;
    const spans = tokenSpans(text);
    const sourceTokens = spans.map((span) => span.token);
    const match = findQuote(sourceTokens, claim.quote);
    if (!match) continue;
    // The neighbourhood of the quote: 60 words either side.
    const near = sourceTokens.slice(Math.max(0, match.start - 60), match.end + 60);
    const nearSet = new Set(near);
    const nearNumbers = new Set(numbersIn(near.join(" ")));
    if (!claimNumbers.every((number) => nearNumbers.has(number))) continue;
    const found = claimWords.filter((word) => nearSet.has(word)).length;
    if (claimWords.length > 0 && found / claimWords.length < 1 / 3) continue;
    // The supporting words as they appear on the page.
    const excerpt = text.slice(spans[match.start]!.start, spans[match.end - 1]!.end).replace(/\s+/g, " ").trim();
    return { verified: true, evidence: { source: id, excerpt } };
  }
  return { verified: false, evidence: null };
}

