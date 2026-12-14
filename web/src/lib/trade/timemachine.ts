import type { Candle, OrbParams, Session } from "./analysis";
import { candlesOf, isFullSession, orbDay, percentile, seeded } from "./analysis";
import { SLOTS } from "./types";

/**
 * Time Machine: plays the opening-range rule on 10,000 made-up days built from the stock's own 5-minute
 * bars. Each simulated bar is a real bar of the same time of day (give or take two bars, 10 minutes),
 * taken from a random past session, scaled to where the made-up day stands. So the days keep the stock's
 * own rhythm (busy opens, quiet middays) without repeating any real day. Seeded, so a run can be repeated.
 * Pure: unit tested in web/test/trade.test.ts; run in a Web Worker by timemachine.worker.ts.
 */

export const MIN_SESSIONS = 20;
export const DEFAULT_REPLAYS = 10_000;
export const DEFAULT_SEED = 19;
const NEIGHBOUR_SLOTS = 2;

/** One past session as ratios, per slot: gap from the previous close, then high, low and close against the open. */
type Shape = { gap: Float64Array; high: Float64Array; low: Float64Array; close: Float64Array };

function shapeOf(session: Session): Shape {
  const shape: Shape = { gap: new Float64Array(SLOTS).fill(NaN), high: new Float64Array(SLOTS).fill(NaN), low: new Float64Array(SLOTS).fill(NaN), close: new Float64Array(SLOTS).fill(NaN) };
  let previous: Candle | null = null;
  for (const candle of candlesOf(session)) {
    if (candle.slot < 0 || candle.slot >= SLOTS) continue;
    shape.gap[candle.slot] = previous && previous.slot === candle.slot - 1 ? candle.open / previous.close : 1;
    shape.high[candle.slot] = candle.high / candle.open;
    shape.low[candle.slot] = candle.low / candle.open;
    shape.close[candle.slot] = candle.close / candle.open;
    previous = candle;
  }
  return shape;
}

export type TimeMachineResult = {
  replays: number;
  seed: number;
  sessionsUsed: number;
  /** Simulated days on which the rule found an entry. */
  tradeDays: number;
  outcomes: { target: number; stop: number; close: number };
  averageR: number;
  medianR: number;
  /** 5th and 95th percentile of one trade's result. */
  lowR: number;
  highR: number;
  /** Runs of 20 trades in a row: the middle result, a bad (5th percentile) and a good (95th) run, and how often a run ended below zero. */
  runs20: { median: number; low: number; high: number; losingShare: number } | null;
};

export function timeMachine(sessions: Session[], params: OrbParams, options: { replays?: number; seed?: number } = {}): TimeMachineResult | { error: string } {
  const full = sessions.filter(isFullSession);
  if (full.length < MIN_SESSIONS) {
    return { error: `Time Machine needs at least ${MIN_SESSIONS} full sessions of 5-minute bars; this data has ${full.length}.` };
  }
  const replays = options.replays ?? DEFAULT_REPLAYS;
  const seed = options.seed ?? DEFAULT_SEED;
  const random = seeded(seed);
  const shapes = full.map(shapeOf);
  // Which sessions have each slot, so a draw never lands on a gap.
  const withSlot: number[][] = Array.from({ length: SLOTS }, (_, slot) => shapes.flatMap((shape, index) => (Number.isNaN(shape.high[slot]!) ? [] : [index])));

  const results: number[] = [];
  const outcomes = { target: 0, stop: 0, close: 0 };
  const candles: Candle[] = [];
  for (let replay = 0; replay < replays; replay++) {
    candles.length = 0;
    let previousClose = 100;
    for (let slot = 0; slot < SLOTS; slot++) {
      const near = Math.min(SLOTS - 1, Math.max(0, slot + Math.floor(random() * (2 * NEIGHBOUR_SLOTS + 1)) - NEIGHBOUR_SLOTS));
      const pool = withSlot[near]!.length ? withSlot[near]! : withSlot[slot]!;
      if (!pool.length) break;
      const from = near === slot || withSlot[near]!.length ? near : slot;
      const shape = shapes[pool[Math.floor(random() * pool.length)]!]!;
      const open = slot === 0 ? 100 : previousClose * shape.gap[from]!;
      const candle = { slot, open, high: open * shape.high[from]!, low: open * shape.low[from]!, close: open * shape.close[from]! };
      candles.push(candle);
      previousClose = candle.close;
    }
    const day = orbDay(candles, params);
    if (!day.trade) continue;
    results.push(day.trade.r);
    if (day.trade.outcome === "target") outcomes.target++;
    else if (day.trade.outcome === "stop") outcomes.stop++;
    else outcomes.close++;
  }

  const sorted = [...results].sort((a, b) => a - b);
  const total = results.reduce((sum, r) => sum + r, 0);
  let runs20: TimeMachineResult["runs20"] = null;
  if (results.length >= 20 * 20) {
    const runs: number[] = [];
    for (let start = 0; start + 20 <= results.length; start += 20) {
      let sum = 0;
      for (let i = start; i < start + 20; i++) sum += results[i]!;
      runs.push(sum);
    }
    runs.sort((a, b) => a - b);
    runs20 = { median: percentile(runs, 0.5), low: percentile(runs, 0.05), high: percentile(runs, 0.95), losingShare: runs.filter((run) => run < 0).length / runs.length };
  }
  return {
    replays,
    seed,
    sessionsUsed: full.length,
    tradeDays: results.length,
    outcomes,
    averageR: results.length ? total / results.length : 0,
    medianR: percentile(sorted, 0.5),
    lowR: percentile(sorted, 0.05),
    highR: percentile(sorted, 0.95),
    runs20,
  };
}
