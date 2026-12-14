import { parseCsv } from "../files/csv";
import type { Bar, Interval, ReadResult, Series } from "./types";
import { slotOf } from "./types";

/**
 * Reads price bars from a CSV export (TradingView, a broker, Nasdaq's historical data page…).
 * Columns are found by name; times become New York exchange time. Pure: unit tested in web/test/trade.test.ts.
 */

const MAX_ROWS = 200_000;

const COLUMNS = {
  stamp: ["datetime", "timestamp", "time", "date", "dateandtime", "datetimeutc"],
  date: ["date", "day", "tradedate"],
  time: ["time", "timeofday"],
  open: ["open", "o", "openprice"],
  high: ["high", "h", "highprice"],
  low: ["low", "l", "lowprice"],
  close: ["close", "closelast", "c", "last", "closeprice", "price"],
  adjClose: ["adjclose", "adjustedclose"],
  volume: ["volume", "vol", "v"],
  symbol: ["symbol", "ticker"],
};

const normalise = (header: string) => header.toLowerCase().replace(/[^a-z]/g, "");

function column(headers: string[], names: string[]): number {
  for (const name of names) {
    const index = headers.indexOf(name);
    if (index >= 0) return index;
  }
  return -1;
}

const NEW_YORK = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** A moment in time as a New York date and time. */
export function newYorkParts(epochMs: number): { date: string; time: string } {
  const parts = Object.fromEntries(NEW_YORK.formatToParts(new Date(epochMs)).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

type Stamp = { date: string; time: string | null; zoned: boolean };

const pad = (value: string | number) => String(value).padStart(2, "0");

function validDate(year: number, month: number, day: number): string | null {
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Parses one date/time cell. Times without a zone are taken as New York exchange time. */
export function parseStamp(raw: string): Stamp | null {
  const value = raw.trim().replace(/^"|"$/g, "");
  if (!value) return null;
  // Unix time, in seconds or milliseconds.
  if (/^\d{9,13}$/.test(value)) {
    const number = Number(value);
    return fromEpoch(number > 1e11 ? number : number * 1000);
  }
  // ISO with a zone (Z or ±hh:mm).
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)) {
    const epoch = Date.parse(value.replace(" ", "T").replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
    return Number.isNaN(epoch) ? null : fromEpoch(epoch);
  }
  let match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/.exec(value);
  if (match) {
    const date = validDate(Number(match[1]), Number(match[2]), Number(match[3]));
    return date ? { date, time: match[4] ? `${pad(match[4])}:${match[5]}` : null, zoned: false } : null;
  }
  // US style: 12/14/2026 or 12/14/2026 09:30 (AM/PM allowed).
  match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?)?$/i.exec(value);
  if (match) {
    const date = validDate(Number(match[3]), Number(match[1]), Number(match[2]));
    if (!date) return null;
    if (!match[4]) return { date, time: null, zoned: false };
    let hour = Number(match[4]);
    const half = match[6]?.toUpperCase();
    if (half === "PM" && hour < 12) hour += 12;
    if (half === "AM" && hour === 12) hour = 0;
    return { date, time: `${pad(hour)}:${match[5]}`, zoned: false };
  }
  return null;
}

function fromEpoch(epochMs: number): Stamp | null {
  if (!Number.isFinite(epochMs)) return null;
  const at = new Date(epochMs);
  // Midnight UTC is how many exports mark a daily bar: keep its calendar date.
  if (at.getUTCHours() === 0 && at.getUTCMinutes() === 0 && at.getUTCSeconds() === 0) {
    return { date: at.toISOString().slice(0, 10), time: null, zoned: true };
  }
  const parts = newYorkParts(epochMs);
  return { date: parts.date, time: parts.time, zoned: true };
}

function number(raw: string | undefined): number {
  if (raw === undefined) return NaN;
  const cleaned = raw.trim().replace(/[$,\s]/g, "");
  return cleaned ? Number(cleaned) : NaN;
}

/** A symbol from a file name: "AAPL.csv", "NASDAQ_AAPL, 5.csv" (TradingView). */
export function symbolFromName(name: string): string | null {
  const base = name.replace(/\.[a-z0-9]+$/i, "");
  const candidate = (base.includes("_") ? base.slice(base.lastIndexOf("_") + 1) : base).split(/[,\s]/)[0] ?? "";
  const symbol = candidate.toUpperCase();
  return /^[A-Z]{1,5}(?:[.-][A-Z])?$/.test(symbol) ? symbol : null;
}

/** Reads a CSV export into one series per symbol. */
export function readPriceCsv(text: string, fileName: string): ReadResult {
  const rows = parseCsv(text).filter((row) => row.some((cell) => cell.trim()));
  if (rows.length < 2) return { ok: false, error: "This file has no rows of prices." };
  if (rows.length > MAX_ROWS) return { ok: false, error: `This file has more than ${MAX_ROWS.toLocaleString("en-US")} rows. Export a shorter period.` };
  const headers = rows[0]!.map(normalise);
  const index = {
    date: column(headers, COLUMNS.date),
    time: column(headers, COLUMNS.time),
    stamp: column(headers, COLUMNS.stamp),
    open: column(headers, COLUMNS.open),
    high: column(headers, COLUMNS.high),
    low: column(headers, COLUMNS.low),
    close: column(headers, COLUMNS.close) >= 0 ? column(headers, COLUMNS.close) : column(headers, COLUMNS.adjClose),
    volume: column(headers, COLUMNS.volume),
    symbol: column(headers, COLUMNS.symbol),
  };
  const missing = (["open", "high", "low", "close"] as const).filter((name) => index[name] < 0);
  if (index.stamp < 0) missing.unshift("date" as never);
  if (missing.length) {
    return { ok: false, error: `Trade Lab could not find these columns: ${missing.join(", ")}. It needs a date (or time), open, high, low and close.` };
  }
  // A separate date column and time-of-day column ("Date", "Time") are read together.
  const splitTime = index.date >= 0 && index.time >= 0 && index.date !== index.time;

  const notes: string[] = [];
  let skipped = 0;
  let assumedZone = false;
  const groups = new Map<string, Bar[]>();
  const fallbackSymbol = symbolFromName(fileName);
  for (const row of rows.slice(1)) {
    const raw = splitTime ? `${row[index.date] ?? ""} ${row[index.time] ?? ""}`.trim() : (row[index.stamp] ?? "");
    const stamp = parseStamp(raw);
    const bar = { open: number(row[index.open]), high: number(row[index.high]), low: number(row[index.low]), close: number(row[index.close]) };
    const volume = index.volume >= 0 ? number(row[index.volume]) : NaN;
    const valid =
      stamp &&
      [bar.open, bar.high, bar.low, bar.close].every((value) => Number.isFinite(value) && value > 0) &&
      bar.high >= Math.max(bar.open, bar.close) - 1e-9 &&
      bar.low <= Math.min(bar.open, bar.close) + 1e-9;
    if (!valid) {
      skipped++;
      continue;
    }
    if (!stamp.zoned && stamp.time) assumedZone = true;
    const symbol = (index.symbol >= 0 ? row[index.symbol]?.trim().toUpperCase() : null) || fallbackSymbol || "PRICES";
    const list = groups.get(symbol) ?? [];
    list.push({ date: stamp.date, time: stamp.time, ...bar, volume: Number.isFinite(volume) ? volume : null });
    groups.set(symbol, list);
  }
  if (!groups.size) return { ok: false, error: "No row in this file has a readable date and prices." };
  if (skipped) notes.push(`${skipped} row${skipped === 1 ? "" : "s"} without a readable date or valid prices ${skipped === 1 ? "was" : "were"} skipped.`);
  if (assumedZone) notes.push("Times without a time zone were read as New York exchange time.");

  const series: Series[] = [];
  for (const [symbol, bars] of groups) {
    const shaped = shapeBars(bars);
    if (!shaped.ok) return { ok: false, error: `${symbol}: ${shaped.error}` };
    series.push({ symbol, interval: shaped.interval, bars: shaped.bars, source: `CSV file ${fileName}`, notes: [...notes, ...shaped.notes] });
  }
  return { ok: true, series };
}

/**
 * Sorts, removes duplicates and decides the bar size: daily, 5-minute, or 1-minute (combined into
 * 5-minute bars). Intraday bars outside regular hours (09:30–16:00 New York) are left out.
 */
export function shapeBars(input: Bar[]): { ok: true; interval: Interval; bars: Bar[]; notes: string[] } | { ok: false; error: string } {
  const notes: string[] = [];
  const unique = new Map<string, Bar>();
  for (const bar of input) unique.set(`${bar.date} ${bar.time ?? ""}`, bar);
  const bars = [...unique.values()].sort((a, b) => (a.date === b.date ? (a.time ?? "").localeCompare(b.time ?? "") : a.date.localeCompare(b.date)));
  if (unique.size < input.length) notes.push(`${input.length - unique.size} repeated bar${input.length - unique.size === 1 ? " was" : "s were"} left out.`);

  const dates = new Set(bars.map((bar) => bar.date));
  const daily = bars.every((bar) => !bar.time || bar.time === "00:00") || dates.size === bars.length;
  if (daily) return { ok: true, interval: "1day", bars: bars.map((bar) => ({ ...bar, time: null })), notes };

  const gaps: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const a = bars[i - 1]!;
    const b = bars[i]!;
    if (a.date !== b.date || !a.time || !b.time) continue;
    const [ah, am] = a.time.split(":").map(Number);
    const [bh, bm] = b.time.split(":").map(Number);
    gaps.push(bh! * 60 + bm! - (ah! * 60 + am!));
  }
  gaps.sort((x, y) => x - y);
  const gap = gaps[Math.floor(gaps.length / 2)] ?? 0;
  if (gap !== 1 && gap !== 5) {
    return { ok: false, error: `Trade Lab reads 1-minute, 5-minute or daily bars; these look like ${gap}-minute bars.` };
  }
  const regular = bars.filter((bar) => slotOf(bar.time) >= 0);
  const outside = bars.length - regular.length;
  if (outside) notes.push(`${outside} bar${outside === 1 ? "" : "s"} outside regular hours (09:30–16:00 New York) ${outside === 1 ? "was" : "were"} left out.`);
  if (!regular.length) return { ok: false, error: "No bar falls in regular trading hours (09:30–16:00 New York)." };
  if (gap === 5) return { ok: true, interval: "5min", bars: regular, notes };

  // One-minute bars: five of them make one 5-minute bar.
  const combined = new Map<string, Bar>();
  for (const bar of regular) {
    const slot = slotOf(bar.time);
    const minute = 9 * 60 + 30 + slot * 5;
    const key = `${bar.date} ${slot}`;
    const time = `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
    const current = combined.get(key);
    if (!current) combined.set(key, { ...bar, time });
    else {
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.close = bar.close;
      current.volume = current.volume !== null && bar.volume !== null ? current.volume + bar.volume : null;
    }
  }
  notes.push("1-minute bars were combined into 5-minute bars.");
  return { ok: true, interval: "5min", bars: [...combined.values()], notes };
}
