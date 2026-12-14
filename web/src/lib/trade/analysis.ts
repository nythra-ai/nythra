import type { Bar, Series } from "./types";
import { SLOTS, slotOf } from "./types";

/**
 * Trade Lab's rules, written for this project from the ideas in the MIT-licensed day-trader-skill
 * repository: an opening-range breakout on 5-minute bars and an RSI bounce on daily bars, each
 * replayed on the past. Long trades only. Pure: unit tested in web/test/trade.test.ts.
 */

/* ---------- Sessions ---------- */

export type Session = { date: string; bars: Bar[] };

export function sessionsOf(series: Series): Session[] {
  const sessions = new Map<string, Bar[]>();
  for (const bar of series.bars) {
    if (slotOf(bar.time) < 0) continue;
    const list = sessions.get(bar.date) ?? [];
    list.push(bar);
    sessions.set(bar.date, list);
  }
  return [...sessions].map(([date, bars]) => ({ date, bars }));
}

/** A session that starts at the open and has most of its bars (half days count: they close at 13:00). */
export function isFullSession(session: Session): boolean {
  return session.bars[0]?.time === "09:30" && session.bars.length >= 40;
}

/* ---------- Trades and their numbers ---------- */

export type Outcome = "target" | "stop" | "close" | "time";

export type Trade = {
  date: string;
  entryAt: string;
  entry: number;
  stop: number;
  target: number;
  exitAt: string;
  exit: number;
  /** Result in R: what was made or lost, in units of the planned risk (entry − stop). */
  r: number;
  outcome: Outcome;
};

export type Plan = { entry: number; stop: number; target: number };

export type Stats = {
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  averageR: number;
  totalR: number;
  /** Deepest fall from a running high of the summed R, as a positive number. */
  maxDrawdownR: number;
  bestR: number;
  worstR: number;
};

export function statsOf(trades: { r: number }[]): Stats {
  let total = 0;
  let peak = 0;
  let drawdown = 0;
  for (const trade of trades) {
    total += trade.r;
    peak = Math.max(peak, total);
    drawdown = Math.max(drawdown, peak - total);
  }
  const wins = trades.filter((trade) => trade.r > 0).length;
  return {
    trades: trades.length,
    wins,
    losses: trades.filter((trade) => trade.r < 0).length,
    winRate: trades.length ? wins / trades.length : 0,
    averageR: trades.length ? total / trades.length : 0,
    totalR: total,
    maxDrawdownR: drawdown,
    bestR: trades.length ? Math.max(...trades.map((trade) => trade.r)) : 0,
    worstR: trades.length ? Math.min(...trades.map((trade) => trade.r)) : 0,
  };
}

/* ---------- Opening-range breakout (5-minute bars) ---------- */

export type OrbParams = {
  /** Length of the opening range: 5, 15 or 30 minutes. */
  rangeMinutes: number;
  /** Stop at the middle of the range, or at its low. */
  stop: "mid" | "low";
  /** Target in multiples of the risk. */
  targetR: number;
  /** No new entries after this New York time. */
  lastEntry: string;
};

export const ORB_DEFAULTS: OrbParams = { rangeMinutes: 15, stop: "mid", targetR: 2, lastEntry: "11:30" };

/** A bar reduced to what the rule needs, so real and simulated sessions run through the same code. */
export type Candle = { slot: number; open: number; high: number; low: number; close: number };

const timeOfSlot = (slot: number) => {
  const minute = 9 * 60 + 30 + slot * 5;
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
};

const lastEntrySlot = (params: OrbParams) => {
  const [hours, minutes] = params.lastEntry.split(":").map(Number);
  return Math.floor(((hours ?? 11) * 60 + (minutes ?? 30) - (9 * 60 + 30)) / 5);
};

export type OrbDay = {
  range: { high: number; low: number } | null;
  trade: Omit<Trade, "date"> | null;
};

/**
 * One session: the range is the high and low of the first bars; the entry is the close of the first
 * later bar that closes above the range high (before the last entry time). The stop is checked before
 * the target in every bar, so a bar that touches both counts as a loss. Exits at the last bar if
 * neither is hit. Prices between bars are not known, so a stop is assumed filled at the stop price.
 */
export function orbDay(candles: Candle[], params: OrbParams): OrbDay {
  const rangeSlots = Math.max(1, Math.round(params.rangeMinutes / 5));
  const opening = candles.filter((candle) => candle.slot < rangeSlots);
  if (opening.length < rangeSlots) return { range: null, trade: null };
  const high = Math.max(...opening.map((candle) => candle.high));
  const low = Math.min(...opening.map((candle) => candle.low));
  const range = { high, low };
  const stopLevel = params.stop === "low" ? low : (high + low) / 2;
  const cutoff = lastEntrySlot(params);
  let open: { entry: number; stop: number; target: number; entrySlot: number } | null = null;
  let last: Candle | null = null;
  for (const candle of candles) {
    if (candle.slot < rangeSlots) continue;
    last = candle;
    if (!open) {
      if (candle.slot <= cutoff && candle.close > high) {
        const risk = candle.close - stopLevel;
        if (risk > 0) open = { entry: candle.close, stop: stopLevel, target: candle.close + params.targetR * risk, entrySlot: candle.slot };
      }
      continue;
    }
    if (candle.low <= open.stop) return { range, trade: closeTrade(open, candle.slot, open.stop, "stop") };
    if (candle.high >= open.target) return { range, trade: closeTrade(open, candle.slot, open.target, "target") };
  }
  if (open && last && last.slot > open.entrySlot) return { range, trade: closeTrade(open, last.slot, last.close, "close") };
  return { range, trade: null };
}

function closeTrade(open: { entry: number; stop: number; target: number; entrySlot: number }, slot: number, exit: number, outcome: Outcome): Omit<Trade, "date"> {
  return {
    entryAt: timeOfSlot(open.entrySlot),
    entry: open.entry,
    stop: open.stop,
    target: open.target,
    exitAt: timeOfSlot(slot),
    exit,
    r: (exit - open.entry) / (open.entry - open.stop),
    outcome,
  };
}

export const candlesOf = (session: Session): Candle[] =>
  session.bars.map((bar) => ({ slot: slotOf(bar.time), open: bar.open, high: bar.high, low: bar.low, close: bar.close }));

/** The rule replayed on every session in the data, oldest first. */
export function orbHistory(sessions: Session[], params: OrbParams): { trades: Trade[]; sessions: number; noTrade: number } {
  const trades: Trade[] = [];
  let used = 0;
  for (const session of sessions) {
    if (!isFullSession(session)) continue;
    used++;
    const day = orbDay(candlesOf(session), params);
    if (day.trade) trades.push({ date: session.date, ...day.trade });
  }
  return { trades, sessions: used, noTrade: used - trades.length };
}

export type OrbToday = {
  date: string;
  range: { high: number; low: number } | null;
  /** What happened in that session, or what the plan would be if the range breaks. */
  trade: Trade | null;
  plan: Plan | null;
};

/** The most recent session in the data, with the plan the rule draws from its opening range. */
export function orbLatest(sessions: Session[], params: OrbParams): OrbToday | null {
  const session = sessions.at(-1);
  if (!session) return null;
  const day = orbDay(candlesOf(session), params);
  if (!day.range) return { date: session.date, range: null, trade: null, plan: null };
  const stop = params.stop === "low" ? day.range.low : (day.range.high + day.range.low) / 2;
  const entry = day.range.high;
  const plan = { entry, stop, target: entry + params.targetR * (entry - stop) };
  return { date: session.date, range: day.range, trade: day.trade ? { date: session.date, ...day.trade } : null, plan };
}

/* ---------- RSI bounce (daily bars) ---------- */

/** Wilder's RSI; null until there are enough bars. */
export function rsi(closes: number[], period = 14): (number | null)[] {
  const values: (number | null)[] = closes.map(() => null);
  if (closes.length <= period) return values;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const change = closes[i]! - closes[i - 1]!;
    if (change > 0) gain += change;
    else loss -= change;
  }
  gain /= period;
  loss /= period;
  const value = () => (loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
  values[period] = value();
  for (let i = period + 1; i < closes.length; i++) {
    const change = closes[i]! - closes[i - 1]!;
    gain = (gain * (period - 1) + Math.max(change, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-change, 0)) / period;
    values[i] = value();
  }
  return values;
}

export type RsiParams = {
  period: number;
  /** The signal comes when RSI rises back above this level after being below it. */
  level: number;
  /** The stop is the lowest low of this many days, up to the signal day. */
  stopDays: number;
  targetR: number;
  /** Exit at the close after this many days if neither stop nor target is hit. */
  maxDays: number;
};

export const RSI_DEFAULTS: RsiParams = { period: 14, level: 30, stopDays: 5, targetR: 2, maxDays: 10 };

function rsiPlan(bars: Bar[], index: number, params: RsiParams): Plan | null {
  const entry = bars[index]!.close;
  const stop = Math.min(...bars.slice(Math.max(0, index - params.stopDays + 1), index + 1).map((bar) => bar.low));
  if (!(stop < entry)) return null;
  return { entry, stop, target: entry + params.targetR * (entry - stop) };
}

/** Every RSI bounce in the data, one trade at a time, oldest first. A trade still open at the end is left out and counted. */
export function rsiHistory(series: Series, params: RsiParams): { trades: Trade[]; open: number } {
  const bars = series.bars;
  const values = rsi(bars.map((bar) => bar.close), params.period);
  const trades: Trade[] = [];
  let open = 0;
  for (let i = 1; i < bars.length; i++) {
    const before = values[i - 1];
    const now = values[i];
    if (before === null || before === undefined || now === null || now === undefined || !(before < params.level && now >= params.level)) continue;
    const plan = rsiPlan(bars, i, params);
    if (!plan) continue;
    let exit: { index: number; price: number; outcome: Outcome } | null = null;
    for (let j = i + 1; j < bars.length && j <= i + params.maxDays; j++) {
      const bar = bars[j]!;
      if (bar.low <= plan.stop) exit = { index: j, price: plan.stop, outcome: "stop" };
      else if (bar.high >= plan.target) exit = { index: j, price: plan.target, outcome: "target" };
      else if (j === i + params.maxDays) exit = { index: j, price: bar.close, outcome: "time" };
      if (exit) break;
    }
    if (!exit) {
      open++;
      break;
    }
    trades.push({
      date: bars[i]!.date,
      entryAt: bars[i]!.date,
      ...plan,
      exitAt: bars[exit.index]!.date,
      exit: exit.price,
      r: (exit.price - plan.entry) / (plan.entry - plan.stop),
      outcome: exit.outcome,
    });
    i = exit.index;
  }
  return { trades, open };
}

export type RsiToday = { date: string; rsi: number | null; signal: boolean; plan: Plan | null };

/** The last day in the data: its RSI, whether it gave a signal, and the plan if it did. */
export function rsiLatest(series: Series, params: RsiParams): RsiToday | null {
  const bars = series.bars;
  if (!bars.length) return null;
  const values = rsi(bars.map((bar) => bar.close), params.period);
  const last = bars.length - 1;
  const now = values[last] ?? null;
  const before = last > 0 ? (values[last - 1] ?? null) : null;
  const signal = now !== null && before !== null && before < params.level && now >= params.level;
  return { date: bars[last]!.date, rsi: now, signal, plan: signal ? rsiPlan(bars, last, params) : null };
}

/* ---------- Honest verdicts ---------- */

/** A small, fast, seeded random number generator (mulberry32), so every run can be repeated. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const percentile = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))]! : 0);

/** A 90% range for the average R of these trades, by resampling them (seeded). */
export function averageRange(rs: number[], seed = 19, rounds = 2000): [number, number] {
  if (!rs.length) return [0, 0];
  const random = seeded(seed);
  const means: number[] = [];
  for (let round = 0; round < rounds; round++) {
    let sum = 0;
    for (let i = 0; i < rs.length; i++) sum += rs[Math.floor(random() * rs.length)]!;
    means.push(sum / rs.length);
  }
  means.sort((a, b) => a - b);
  return [percentile(means, 0.05), percentile(means, 0.95)];
}

export type Verdict = { tone: "few" | "edge" | "loss" | "coin"; text: string };

export const MIN_TRADES_FOR_VERDICT = 10;

/**
 * Plain words for what the past says, never a promise. "Edge" needs both the replay of the real days
 * (its whole 90% range above zero) and the simulated days to agree.
 */
export function verdictOf(rs: number[], simulatedAverage: number | null): Verdict {
  if (rs.length < MIN_TRADES_FOR_VERDICT) {
    return { tone: "few", text: `Only ${rs.length} trade${rs.length === 1 ? "" : "s"} in this data: too few to say anything. Load a longer period.` };
  }
  const [low, high] = averageRange(rs);
  if (low > 0 && (simulatedAverage === null || simulatedAverage > 0)) {
    return { tone: "edge", text: "In this data the rule made money on average, and the result holds up when the trades are reshuffled. Past prices are not a promise." };
  }
  if (high < 0 && (simulatedAverage === null || simulatedAverage < 0)) {
    return { tone: "loss", text: "In this data the rule lost money on average. Trading it as it is would likely cost you." };
  }
  return { tone: "coin", text: "Close to a coin flip: in this data the result could go either way." };
}

export { SLOTS };
