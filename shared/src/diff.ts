/** Line differences (longest common subsequence), shared by File Lab and Watchers. Pure. */

export type LineChange = { type: "same" | "added" | "removed"; text: string };

/**
 * Line diff (longest common subsequence). Long documents are compared after trimming the shared
 * start and end, and capped so the browser stays responsive.
 */
export function diffLines(a: string[], b: string[], maxLines = 4000): LineChange[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA).slice(0, maxLines);
  const midB = b.slice(start, endB).slice(0, maxLines);
  const n = midA.length;
  const m = midB.length;
  // lengths[i][j] = LCS length of midA[i:] and midB[j:]
  const lengths = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i]![j] = midA[i] === midB[j] ? lengths[i + 1]![j + 1]! + 1 : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!);
    }
  }
  const middle: LineChange[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      middle.push({ type: "same", text: midA[i]! });
      i++;
      j++;
    } else if (lengths[i + 1]![j]! >= lengths[i]![j + 1]!) {
      middle.push({ type: "removed", text: midA[i]! });
      i++;
    } else {
      middle.push({ type: "added", text: midB[j]! });
      j++;
    }
  }
  while (i < n) middle.push({ type: "removed", text: midA[i++]! });
  while (j < m) middle.push({ type: "added", text: midB[j++]! });
  return [
    ...a.slice(0, start).map((text) => ({ type: "same" as const, text })),
    ...middle,
    ...a.slice(endA).map((text) => ({ type: "same" as const, text })),
  ];
}
