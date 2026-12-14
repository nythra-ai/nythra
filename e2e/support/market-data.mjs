// Made-up price data for Trade Lab's tests: deterministic (seeded), shaped like Twelve Data's
// time_series reply and like a TradingView CSV export. Not real prices of any company.

/** mulberry32, the same small seeded generator Trade Lab uses. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n) => String(n).padStart(2, "0");

/** Weekdays from a start date (UTC calendar), as YYYY-MM-DD. */
export function tradingDays(start, count) {
  const days = [];
  const at = new Date(`${start}T12:00:00Z`);
  while (days.length < count) {
    const weekday = at.getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(at.toISOString().slice(0, 10));
    at.setUTCDate(at.getUTCDate() + 1);
  }
  return days;
}

const round = (n) => Math.round(n * 100) / 100;

/** 5-minute bars, 09:30–15:55 New York, for `sessions` weekdays. */
export function intradayBars({ sessions = 30, seed = 7, start = "2026-10-01", price = 50 } = {}) {
  const random = seeded(seed);
  const bars = [];
  let close = price;
  for (const date of tradingDays(start, sessions)) {
    let open = round(close * (1 + (random() - 0.5) * 0.01));
    // Some days trend up after the open, some down: the opening-range rule sees wins and losses.
    const drift = (random() - 0.45) * 0.004;
    for (let slot = 0; slot < 78; slot++) {
      const minute = 9 * 60 + 30 + slot * 5;
      const move = drift * (slot < 30 ? 1 : 0.3) + (random() - 0.5) * 0.004;
      const next = round(open * (1 + move));
      const high = round(Math.max(open, next) * (1 + random() * 0.0015));
      const low = round(Math.min(open, next) * (1 - random() * 0.0015));
      bars.push({ datetime: `${date} ${pad(Math.floor(minute / 60))}:${pad(minute % 60)}:00`, open, high, low, close: next, volume: Math.round(5000 + random() * 20000) });
      open = next;
    }
    close = open;
  }
  return bars;
}

/** Daily bars with sell-offs and recoveries, so the RSI dips below 30 and climbs back now and then. */
export function dailyBars({ days = 320, seed = 11, start = "2025-06-02", price = 80 } = {}) {
  const random = seeded(seed);
  const bars = [];
  let close = price;
  const list = tradingDays(start, days);
  list.forEach((date, index) => {
    const phase = index % 40;
    const move = phase >= 20 && phase < 28 ? -0.018 - random() * 0.01 : phase >= 28 && phase < 36 ? 0.016 + random() * 0.01 : (random() - 0.48) * 0.02;
    const open = round(close * (1 + (random() - 0.5) * 0.004));
    const next = round(open * (1 + move));
    const high = round(Math.max(open, next) * (1 + random() * 0.006));
    const low = round(Math.min(open, next) * (1 - random() * 0.006));
    bars.push({ datetime: date, open, high, low, close: next, volume: Math.round(1e6 + random() * 2e6) });
    close = next;
  });
  return bars;
}

/** Twelve Data's time_series reply (values as strings, oldest first because order=asc). */
export function twelveDataReply(symbol, interval, bars) {
  return {
    meta: { symbol, interval, currency: "USD", exchange_timezone: "America/New_York", exchange: "NASDAQ", mic_code: "XNGS", type: "Common Stock" },
    values: bars.map((bar) => ({ datetime: bar.datetime, open: String(bar.open), high: String(bar.high), low: String(bar.low), close: String(bar.close), volume: String(bar.volume) })),
    status: "ok",
  };
}

/** A TradingView-style CSV: unix seconds, then open, high, low, close, Volume. */
export function tradingViewCsv(bars) {
  const rows = ["time,open,high,low,close,Volume"];
  for (const bar of bars) {
    // New York is UTC−4 until 1 Nov 2026 and UTC−5 after (daylight saving).
    const [date, clock = "00:00:00"] = bar.datetime.split(" ");
    const offset = date < "2026-11-01" ? "-04:00" : "-05:00";
    rows.push([Math.round(Date.parse(`${date}T${clock}${offset}`) / 1000), bar.open, bar.high, bar.low, bar.close, bar.volume].join(","));
  }
  return rows.join("\n");
}
