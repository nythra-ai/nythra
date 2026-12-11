import type { LibraryKind, Seal } from "@nythra/shared";
import { hmacHex, sha256Hex, timingSafeEqual } from "../lib/crypto";

/**
 * Seals and signatures for "Unedited · verified". All keyed with the session secret under their own
 * prefixes, so a seal can never be confused with a cookie or a code.
 */

/** JSON with object keys sorted, so the same value always hashes the same. Pure. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map((item) => (item === undefined ? "null" : canonicalJson(item))).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
}

export const contentHash = (content: unknown) => sha256Hex(canonicalJson(content));

/** Issued by the route that produced a result. */
export async function sealResult(secret: string, kind: LibraryKind, content: unknown, at = Date.now()): Promise<Seal> {
  return { at, sig: await hmacHex(secret, `seal:v1|${kind}|${at}|${await contentHash(content)}`) };
}

export async function checkSeal(secret: string, kind: LibraryKind, content: unknown, seal: unknown): Promise<number | null> {
  const value = seal as Partial<Seal> | null;
  if (!value || typeof value.at !== "number" || typeof value.sig !== "string") return null;
  const expected = await hmacHex(secret, `seal:v1|${kind}|${value.at}|${await contentHash(content)}`);
  return timingSafeEqual(expected, value.sig) ? value.at : null;
}

export type SignedFields = { id: string; userId: string; kind: string; origin: string; producedAt: number; contentHash: string };

export const signItem = (secret: string, item: SignedFields) =>
  hmacHex(secret, `library:v1|${item.id}|${item.userId}|${item.kind}|${item.origin}|${item.producedAt}|${item.contentHash}`);

/** True only when the stored content still hashes to what was signed, and the signature is ours. */
export async function verifyItem(secret: string, item: SignedFields & { content: string; signature: string }): Promise<boolean> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(item.content);
  } catch {
    return false;
  }
  const hash = await contentHash(parsed);
  if (!timingSafeEqual(hash, item.contentHash)) return false;
  return timingSafeEqual(await signItem(secret, item), item.signature);
}
