import { BRIEFING_TOPICS, WATCHED_PACKAGES_MAX } from "@nythra/shared";
import type { CreateWatcherRequest, WatchedPackage, WatcherConfig, WatcherKind, WatcherSchedule } from "@nythra/shared";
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
  if (body.kind === "briefing") {
    const list = Array.isArray(body.topics) ? body.topics : [];
    const topics: string[] = [];
    for (const item of list) {
      const topic = typeof item === "string" ? item.replace(/\s+/g, " ").trim() : "";
      if (!topic) continue;
      if (topic.length < 3 || topic.length > BRIEFING_TOPICS.chars) return `Write each topic in 3 to ${BRIEFING_TOPICS.chars} characters.`;
      if (!topics.some((other) => other.toLowerCase() === topic.toLowerCase())) topics.push(topic);
    }
    if (topics.length < BRIEFING_TOPICS.min || topics.length > BRIEFING_TOPICS.max) {
      return `A Trend Briefing follows ${BRIEFING_TOPICS.min} to ${BRIEFING_TOPICS.max} different topics.`;
    }
    return { kind: "briefing", name: name || `Briefing: ${topics.join(", ")}`.slice(0, 80), schedule: body.schedule, config: { topics } };
  }
  if (body.kind === "site-health") {
    const raw = typeof body.site === "string" ? body.site.trim() : "";
    const target = openableUrl(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`, testHosts);
    if (!raw || !target) return "Give the public address of the page to keep an eye on.";
    return { kind: "site-health", name: name || `Health: ${target.host}`, schedule: body.schedule, config: { site: target.url } };
  }
  if (body.kind === "dependencies") {
    const list = Array.isArray(body.packages) ? body.packages : [];
    const packages: WatchedPackage[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      const packageName = typeof item?.name === "string" ? item.name.trim() : "";
      const version = typeof item?.version === "string" ? item.version.trim() : "";
      if (!/^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]{0,213}$/i.test(packageName) || !/^\d+\.\d+\.\d+[\w.+-]{0,40}$/.test(version)) continue;
      const key = `${packageName}@${version}`;
      if (!seen.has(key)) {
        seen.add(key);
        packages.push({ name: packageName, version });
      }
    }
    if (!packages.length) return "Give the packages to follow, with exact versions (open a package-lock.json).";
    if (packages.length > WATCHED_PACKAGES_MAX) return `A Security Watch follows at most ${WATCHED_PACKAGES_MAX} packages.`;
    const source = typeof body.source === "string" ? body.source.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    return { kind: "dependencies", name: name || `Dependencies: ${source || `${packages.length} packages`}`, schedule: body.schedule, config: { packages, source: source || "pasted list" } };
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
