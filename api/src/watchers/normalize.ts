import { diffLines } from "@nythra/shared";

/**
 * Turning page text into a snapshot that changes only when the content does: dates, times,
 * "3 hours ago", view counters, random tokens and ad labels are masked, so they never count as a
 * change. Pure, unit tested.
 */

const MONTHS = "(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|jun(e)?|jul(y)?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)";
const DAYS = "(mon(day)?|tue(s(day)?)?|wed(nesday)?|thu(rs(day)?)?|fri(day)?|sat(urday)?|sun(day)?)";

const COSMETIC: [RegExp, string][] = [
  // 2026-12-11, 2026-12-11T10:42:00Z
  [/\b\d{4}-\d{2}-\d{2}(?:[T ]\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:z|[+-]\d{2}:?\d{2})?)?\b/gi, "‹date›"],
  // 11/12/2026, 11.12.26
  [/\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/g, "‹date›"],
  // Dec 11, 2026 · 11 December 2026 · Thursday, 11 Dec
  [new RegExp(`\\b(${DAYS},?\\s+)?(\\d{1,2}(st|nd|rd|th)?\\s+${MONTHS}\\.?(,?\\s+\\d{4})?|${MONTHS}\\.?\\s+\\d{1,2}(st|nd|rd|th)?(,?\\s+\\d{4})?)\\b`, "gi"), "‹date›"],
  // 10:42, 10:42:07, 3:05 pm
  [/\b\d{1,2}:\d{2}(:\d{2})?\s*(am|pm)?\b/gi, "‹time›"],
  // 3 hours ago, a minute ago, yesterday
  [/\b(\d+|a|an|one)\s+(second|minute|hour|day|week|month|year)s?\s+ago\b|\b(just now|yesterday|today)\b/gi, "‹when›"],
  // Updated: …, Last updated …
  [/\b(last\s+)?(updated|modified|published|posted)\s*:?\s*‹(date|when|time)›/gi, "‹updated›"],
  // 1,234 views / 56 comments / 2.3k likes
  [/\b\d[\d,.]*\s*[km]?\s+(views?|comments?|likes?|shares?|reads?|readers|reactions?|followers?|online)\b/gi, "‹count› $1"],
  // Copyright years
  [/(©|\(c\)|copyright)\s*\d{4}(\s*[-–]\s*\d{4})?/gi, "©"],
  // Random tokens: long runs of letters and digits mixed (session ids, cache busters, nonces)
  [/\b(?=[a-z0-9_-]*\d)(?=[a-z0-9_-]*[a-z])[a-z0-9_-]{20,}\b/gi, "‹token›"],
];

const AD_LINE = /^(advertisement|advertisements|sponsored( content)?|promoted|ad|ads|paid content|partner content|skip ad|close ad)$/i;

/** One line per paragraph, cosmetic parts masked, empty and ad lines dropped. */
export function normalizeSnapshot(text: string): string {
  const lines: string[] = [];
  for (const raw of text.split(/\n+/)) {
    let line = raw.replace(/\s+/g, " ").trim();
    if (!line || AD_LINE.test(line)) continue;
    for (const [pattern, replacement] of COSMETIC) line = line.replace(pattern, replacement);
    line = line.replace(/\s+/g, " ").trim();
    if (line.replace(/‹[a-z]+›/g, "").replace(/[^\p{L}\p{N}]/gu, "").length < 3) continue;
    if (lines.at(-1) !== line) lines.push(line);
  }
  return lines.join("\n");
}

export type Change = { changed: boolean; added: string[]; removed: string[] };

/** Lines added and removed between two snapshots; a change counts only if it carries real words. */
export function detectChange(before: string, after: string, minChars = 15): Change {
  if (before === after) return { changed: false, added: [], removed: [] };
  const changes = diffLines(before ? before.split("\n") : [], after ? after.split("\n") : []);
  const added = changes.filter((change) => change.type === "added").map((change) => change.text);
  const removed = changes.filter((change) => change.type === "removed").map((change) => change.text);
  const weight = [...added, ...removed].join("").replace(/‹[a-z]+›/g, "").replace(/[^\p{L}\p{N}]/gu, "").length;
  return { changed: weight >= minChars, added: added.slice(0, 40), removed: removed.slice(0, 40) };
}

export type NewsItem = { url: string; title: string };

/** News: articles not seen before. */
export function newArticles(seen: string[], results: NewsItem[]): NewsItem[] {
  const known = new Set(seen);
  return results.filter((item) => item.url && !known.has(item.url));
}
