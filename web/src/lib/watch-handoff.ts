import type { WatchedPackage } from "@nythra/shared";

/**
 * Hands a package list from a Dependency Check to the Watchers form in the same tab (through
 * sessionStorage, not the address, so the list never lands in a URL or a log). Read once.
 */
const KEY = "nythra.watch-packages";

export function handWatchPackages(packages: WatchedPackage[], source: string) {
  sessionStorage.setItem(KEY, JSON.stringify({ packages, source }));
}

export function takeWatchHandoff(): { packages: WatchedPackage[]; source: string } | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as { packages?: WatchedPackage[]; source?: string };
    return Array.isArray(value.packages) ? { packages: value.packages, source: String(value.source ?? "") } : null;
  } catch {
    return null;
  }
}
