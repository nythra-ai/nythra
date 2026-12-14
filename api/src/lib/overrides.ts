import { base64url } from "./crypto";
import { mergeLimits, readConfig } from "./config";
import type { Bindings, Config, Limits } from "./config";

/**
 * Changes made through guardians (phase 12) live in `settings` rows starting with "override:" and
 * apply on top of the environment: limits, the admin list, and replaced provider keys (encrypted).
 */

export const KEY_NAMES = ["OPENROUTER_API_KEY", "TAVILY_API_KEY", "RESEND_API_KEY", "GOOGLE_API_KEY", "TWELVE_DATA_API_KEY"] as const;
export type KeyName = (typeof KEY_NAMES)[number];

const encoder = new TextEncoder();

async function aesKey(secret: string) {
  const raw = await crypto.subtle.digest("SHA-256", encoder.encode(`keys:v1:${secret}`));
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

const fromBase64url = (value: string) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

/** Encrypts a secret for storage in D1 (AES-GCM, key derived from the session secret). */
export async function encryptSecret(secret: string, value: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret), encoder.encode(value)));
  return `v1.${base64url(iv)}.${base64url(data)}`;
}

export async function decryptSecret(secret: string, stored: string): Promise<string | null> {
  const [version, iv, data] = stored.split(".");
  if (version !== "v1" || !iv || !data) return null;
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64url(iv) }, await aesKey(secret), fromBase64url(data)));
  } catch {
    return null;
  }
}

type Row = { key: string; value: string };
let cache: { at: number; rows: Row[] } | null = null;
const TTL_MS = 5000;

/** Forget cached overrides (after a guardian action ran in this isolate). */
export function invalidateOverrides() {
  cache = null;
}

async function overrideRows(db: D1Database): Promise<Row[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.rows;
  const { results } = await db.prepare("SELECT key, value FROM settings WHERE key >= 'override:' AND key < 'override;'").all<Row>();
  cache = { at: Date.now(), rows: results };
  return results;
}

/** Applies stored overrides to a config. Pure apart from decryption. */
export async function applyOverrides(config: Config, rows: Row[], env: Pick<Bindings, "EMAIL_FROM" | "EMAIL_SEND_IN_DEV">): Promise<Config> {
  const next: Config = { ...config };
  for (const row of rows) {
    if (row.key === "override:limits") {
      try {
        next.limits = mergeLimits(next.limits, JSON.parse(row.value)) as Limits;
      } catch {
        // A broken row changes nothing.
      }
    } else if (row.key === "override:admins") {
      try {
        const list = JSON.parse(row.value) as unknown;
        if (Array.isArray(list)) next.adminEmails = list.filter((item): item is string => typeof item === "string" && item.includes("@")).map((item) => item.toLowerCase());
      } catch {
        // Ignored.
      }
    } else if (row.key.startsWith("override:key:") && config.sessionSecret) {
      const name = row.key.slice("override:key:".length) as KeyName;
      const value = await decryptSecret(config.sessionSecret, row.value);
      if (!value) continue;
      if (name === "OPENROUTER_API_KEY") next.openRouterKey = value;
      if (name === "TAVILY_API_KEY") next.tavilyKey = value;
      if (name === "GOOGLE_API_KEY") next.googleApiKey = value;
      if (name === "TWELVE_DATA_API_KEY") next.twelveDataKey = value;
      if (name === "RESEND_API_KEY") next.email = { resendKey: value, from: config.email?.from ?? env.EMAIL_FROM ?? "Nythra <onboarding@resend.dev>", sendInDev: config.email?.sendInDev ?? env.EMAIL_SEND_IN_DEV === "1" };
    }
  }
  return next;
}

/** The environment's configuration plus guardian-approved overrides. Use this everywhere a config is needed. */
export async function loadConfig(env: Bindings): Promise<Config> {
  const config = readConfig(env);
  let rows: Row[] = [];
  try {
    rows = await overrideRows(env.DB);
  } catch {
    // Before migrations ran, or D1 is down: the environment alone applies.
  }
  return applyOverrides(config, rows, env);
}

/** Development only: tests move the guardian clock forward instead of waiting 24 hours. */
export async function guardianNow(db: D1Database, isDev: boolean): Promise<number> {
  if (!isDev) return Date.now();
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'dev:clock'").first<{ value: string }>();
  return Date.now() + (Number(row?.value) || 0);
}
