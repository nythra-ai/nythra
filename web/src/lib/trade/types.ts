/** Trade Lab's price data, whatever its source (CSV, Nythra's data, a visitor's own key). */

export type Interval = "5min" | "1day";

/** One bar. `date` is the New York trading day (YYYY-MM-DD); `time` is New York time (HH:MM), null for daily bars. */
export type Bar = { date: string; time: string | null; open: number; high: number; low: number; close: number; volume: number | null };

export type Series = {
  symbol: string;
  interval: Interval;
  /** Oldest first, one bar per date (daily) or per date and time (5-minute), regular hours only. */
  bars: Bar[];
  /** Where the bars came from, shown with every result. */
  source: string;
  /** Honest notes about what was dropped or assumed while reading. */
  notes: string[];
};

export type ReadResult = { ok: true; series: Series[] } | { ok: false; error: string };

/** Minutes after midnight for "HH:MM". */
export function minutesOf(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}

export const OPEN_MINUTE = 9 * 60 + 30;
export const CLOSE_MINUTE = 16 * 60;
/** Five-minute slots in a regular session (09:30 to 15:55). */
export const SLOTS = (CLOSE_MINUTE - OPEN_MINUTE) / 5;

/** The slot index of a 5-minute bar (0 = 09:30), or -1 outside regular hours. */
export function slotOf(time: string | null): number {
  if (!time) return -1;
  const minute = minutesOf(time);
  if (minute < OPEN_MINUTE || minute >= CLOSE_MINUTE) return -1;
  return Math.floor((minute - OPEN_MINUTE) / 5);
}
