import type { CreateWatcherRequest, WatcherConfig, WatcherKind, WatcherSchedule } from "@nythra/shared";
import { openableUrl, safeSelector } from "../research/fetch-page";

/** Checks a request to create a watcher. Pure (given the development test hosts). */

export type WatcherDraft = { kind: WatcherKind; name: string; schedule: WatcherSchedule; config: WatcherConfig };

export const SCHEDULE_MS: Record<WatcherSchedule, number> = { daily: 24 * 60 * 60 * 1000, weekly: 7 * 24 * 60 * 60 * 1000 };

export function parseWatcherRequest(value: unknown, maxUrls: number, testHosts: string[] = []): WatcherDraft | string {
  const body = value as CreateWatcherRequest | null;
  if (!body || typeof body !== "object") return "Say what to watch.";
  if (body.schedule !== "daily" && body.schedule !== "weekly") return "Choose daily or weekly checks.";
  const name = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";

  if (body.kind === "news") {
    const topic = typeof body.topic === "string" ? body.topic.replace(/\s+/g, " ").trim() : "";
    if (topic.length < 3 || topic.length > 120) return "Write a news topic of 3 to 120 characters.";
    return { kind: "news", name: name || `News: ${topic}`, schedule: body.schedule, config: { topic } };
  }
  if (body.kind !== "page" && body.kind !== "competitors") return "Choose what kind of watcher this is.";
  const raw = Array.isArray(body.urls) ? body.urls.filter((url): url is string => typeof url === "string" && url.trim() !== "") : [];
  const urls: string[] = [];
  for (const candidate of raw) {
    const withScheme = /^https?:\/\//i.test(candidate.trim()) ? candidate.trim() : `https://${candidate.trim()}`;
    const target = openableUrl(withScheme, testHosts);
    if (!target) return `“${candidate}” is not a public web address.`;
    if (!urls.includes(target.url)) urls.push(target.url);
  }
  if (body.kind === "page" && urls.length !== 1) return "A page watcher follows one address.";
  if (body.kind === "competitors" && (urls.length < 2 || urls.length > maxUrls)) return `A competitor watcher follows 2 to ${maxUrls} addresses.`;
  let selector: string | null = null;
  if (body.selector !== undefined && body.selector !== "") {
    selector = safeSelector(body.selector);
    if (!selector) return "That part of the page (CSS selector) is not one Nythra accepts.";
  }
  const hosts = urls.map((url) => new URL(url).hostname);
  const fallback = body.kind === "page" ? hosts[0]! : `Competitors: ${hosts.slice(0, 3).join(", ")}${hosts.length > 3 ? "…" : ""}`;
  return { kind: body.kind, name: name || fallback, schedule: body.schedule, config: { urls, selector } };
}
