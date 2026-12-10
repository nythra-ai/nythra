import type { TaskStatus } from "@nythra/shared";

/** Statuses that will still change on their own. */
export const ACTIVE: TaskStatus[] = ["waiting", "running"];
export const isActive = (status: TaskStatus) => ACTIVE.includes(status);

/** "example.com, news.example.org" or one per line → a list. */
export function sitesFromText(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((site) => site.trim())
    .filter(Boolean);
}

const NOTIFY_KEY = "nythra.task-notify";

/** Browser notifications for finished tasks: the person opts in, and the browser must allow it. */
export function notificationsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

export function notificationsOn(): boolean {
  return notificationsSupported() && Notification.permission === "granted" && localStorage.getItem(NOTIFY_KEY) === "1";
}

export async function turnOnNotifications(): Promise<boolean> {
  if (!notificationsSupported()) return false;
  const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") return false;
  localStorage.setItem(NOTIFY_KEY, "1");
  window.dispatchEvent(new Event("nythra:task-notify"));
  return true;
}

export function turnOffNotifications() {
  localStorage.removeItem(NOTIFY_KEY);
  window.dispatchEvent(new Event("nythra:task-notify"));
}

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 4, maximumFractionDigits: 4 });
export const usd = (value: number) => money.format(value);

export function duration(from: string | null, to: string | null): string {
  if (!from || !to) return "–";
  const seconds = Math.max(0, (Date.parse(to) - Date.parse(from)) / 1000);
  return seconds < 60 ? `${seconds.toFixed(1)} s` : `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;
}
