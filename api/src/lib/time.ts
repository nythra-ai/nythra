/** UTC calendar helpers. Days reset at 00:00 UTC. */

export function utcDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function utcMonth(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 7);
}

export function nextUtcMidnight(now = Date.now()): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
}

export function startOfUtcDay(now = Date.now()): number {
  return nextUtcMidnight(now) - 24 * 60 * 60 * 1000;
}

/** The UTC day `days` before `day` ("YYYY-MM-DD"). */
export function shiftDay(day: string, days: number): string {
  return utcDay(Date.parse(`${day}T00:00:00Z`) + days * 24 * 60 * 60 * 1000);
}
