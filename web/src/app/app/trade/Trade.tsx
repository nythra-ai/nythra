"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { LIMITS } from "@nythra/shared";
import { refreshStatus } from "@/lib/status";
import type { OrbParams, Plan, RsiParams, Stats, Trade as TradeRow, Verdict } from "@/lib/trade/analysis";
import { ORB_DEFAULTS, RSI_DEFAULTS, isFullSession, orbHistory, orbLatest, rsi, rsiHistory, rsiLatest, sessionsOf, statsOf, verdictOf } from "@/lib/trade/analysis";
import { readPriceCsv } from "@/lib/trade/csv";
import { parseHouseIndex, parsePtr, pdfCells, ptrPdfUrl, searchFilings, unzipIndex } from "@/lib/trade/house";
import type { PtrFiling, PtrTransaction } from "@/lib/trade/house";
import { findCompany, quarterlyFigures, recentEightKs, secCompanyUrl } from "@/lib/trade/sec";
import type { CompanyFacts, EightK, QuarterRow, Submissions, TickerList } from "@/lib/trade/sec";
import { sizePosition } from "@/lib/trade/sizing";
import { runTimeMachine } from "@/lib/trade/run-timemachine";
import { MIN_SESSIONS } from "@/lib/trade/timemachine";
import type { TimeMachineResult } from "@/lib/trade/timemachine";
import { OWN_KEY_STORAGE, loadFromNythra, loadWithOwnKey } from "@/lib/trade/twelvedata";
import type { Interval, Series } from "@/lib/trade/types";
import shield from "../shield/shield.module.css";
import styles from "./trade.module.css";

const price = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signedR = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}R`;
const percent = (value: number) => `${Math.round(value * 100)}%`;
const usd = (value: number) => {
  const sign = value < 0 ? "−" : "";
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  return `${sign}$${abs.toLocaleString("en-US")}`;
};
const OUTCOME: Record<TradeRow["outcome"], string> = { target: "Target", stop: "Stop", close: "Session close", time: "Time exit" };

/**
 * Trade Lab: analysis of US stocks from price bars the person brings (CSV), loads with Nythra's data or
 * with their own key, plus official public records. Analysis only: it never places orders.
 */
export function Trade({ embedded = false }: { embedded?: boolean } = {}) {
  const [series, setSeries] = useState<Series[]>([]);
  const [selected, setSelected] = useState(0);
  const [plan, setPlan] = useState<{ plan: Plan; label: string; at: number } | null>(null);
  const current = series[selected] ?? null;

  function add(list: Series[]) {
    setSeries((before) => {
      const kept = before.filter((item) => !list.some((added) => added.symbol === item.symbol && added.interval === item.interval));
      const next = [...kept, ...list];
      setSelected(next.length - 1);
      return next;
    });
  }

  return (
    <div className={shield.page}>
      {!embedded && (
        <>
          <h1 className={shield.title}>Trade Lab</h1>
          <p className={shield.lead}>
            Analysis of US stocks: scan price bars for two classic setups, plan the entry, stop and target, replay the rule on past days and on
            10,000 simulated ones, size a position against your own limits, and read companies&apos; SEC filings and House members&apos; trade
            reports.
          </p>
        </>
      )}
      <p className={styles.notice} role="note" data-testid="trade-notice">
        <strong>Not financial advice.</strong> Trade Lab shows what past prices and public records say; it does not tell you what to buy or
        sell, and past results do not promise future ones. It never places orders, and it has no live prices or price alerts.
      </p>

      <DataPanel onLoaded={add} />

      {series.length > 0 && (
        <div className={styles.chips} role="tablist" aria-label="Loaded price data">
          {series.map((item, index) => (
            <button
              key={`${item.symbol}-${item.interval}`}
              type="button"
              role="tab"
              aria-selected={index === selected}
              className={index === selected ? styles.chipActive : styles.chip}
              onClick={() => setSelected(index)}
            >
              {item.symbol} · {item.interval === "5min" ? "5-min" : "daily"}
            </button>
          ))}
        </div>
      )}

      {current && <SeriesView key={`${current.symbol}-${current.interval}-${current.source}`} series={current} onPlan={(next, label) => setPlan({ plan: next, label, at: Date.now() })} />}

      <SizingPanel key={plan?.at ?? 0} plan={plan} />
      <FilingsPanel key={`sec-${current?.symbol ?? ""}`} symbol={current?.symbol ?? ""} />
      <CongressPanel symbol={current?.symbol ?? ""} />

      {current && (
        <section className={shield.panel} aria-label="More on this stock">
          <h2 className={shield.sectionTitle}>More on {current.symbol}</h2>
          <p className={shield.note}>
            <Link className={shield.link} href={`/app/research?q=${encodeURIComponent(`What is the latest news and outlook for ${current.symbol} stock, from reliable sources?`)}`} data-testid="trade-research">
              Research this company
            </Link>{" "}
            with sources (Research Desk), or{" "}
            <Link className={shield.link} href={`/app/watchers?kind=news&topic=${encodeURIComponent(`${current.symbol} stock`)}`} data-testid="trade-watch">
              watch news on {current.symbol}
            </Link>{" "}
            every day (Watchers).
          </p>
        </section>
      )}
    </div>
  );
}

/* ---------- Price data ---------- */

type Source = "nythra" | "csv" | "key";

function DataPanel({ onLoaded }: { onLoaded: (series: Series[]) => void }) {
  const [source, setSource] = useState<Source>("nythra");
  const [symbol, setSymbol] = useState("");
  const [interval, setBarSize] = useState<Interval>("5min");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(() => (typeof window === "undefined" ? null : window.localStorage.getItem(OWN_KEY_STORAGE)));
  const [keyInput, setKeyInput] = useState("");

  async function load(event: React.FormEvent) {
    event.preventDefault();
    const wanted = symbol.trim().toUpperCase();
    if (!wanted) return;
    setBusy(true);
    setError(null);
    const result = source === "key" && savedKey ? await loadWithOwnKey(wanted, interval, savedKey) : await loadFromNythra(wanted, interval);
    setBusy(false);
    if (source === "nythra") void refreshStatus();
    if (result.ok) onLoaded([result.series]);
    else setError(result.error);
  }

  async function open(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    const loaded: Series[] = [];
    for (const file of Array.from(files)) {
      if (file.size > LIMITS.maxFileBytes) {
        setError(`${file.name} is larger than 10 MB. Export a shorter period.`);
        return;
      }
      const result = readPriceCsv(await file.text(), file.name);
      if (!result.ok) {
        setError(`${file.name}: ${result.error}`);
        return;
      }
      loaded.push(...result.series);
    }
    onLoaded(loaded);
  }

  return (
    <section className={shield.panel} aria-label="Price data">
      <h2 className={shield.sectionTitle}>Price data</h2>
      <div className={shield.segments} role="radiogroup" aria-label="Where the prices come from">
        {(
          [
            ["nythra", "Nythra's data"],
            ["csv", "Your CSV file"],
            ["key", "Your own data key"],
          ] as [Source, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={source === id} className={source === id ? shield.segmentActive : shield.segment} onClick={() => setSource(id)}>
            {label}
          </button>
        ))}
      </div>

      {source === "csv" ? (
        <>
          <label className={shield.label} htmlFor="trade-csv">
            CSV with date (or time), open, high, low and close: daily, 5-minute or 1-minute bars
          </label>
          <input id="trade-csv" type="file" accept=".csv,text/csv,.txt" multiple data-testid="trade-csv" onChange={(event) => {
              const input = event.target;
              void open(input.files).then(() => {
                input.value = "";
              });
            }}
          />
          <p className={shield.note}>
            Exports from TradingView, a broker or Nasdaq&apos;s historical data page work. The file is read in your browser and never uploaded. A
            column named symbol or ticker splits one file into several stocks.
          </p>
        </>
      ) : source === "key" && !savedKey ? (
        <form
          className={shield.panelBody}
          onSubmit={(event) => {
            event.preventDefault();
            const key = keyInput.trim();
            if (!key) return;
            localStorage.setItem(OWN_KEY_STORAGE, key);
            setSavedKey(key);
            setKeyInput("");
          }}
        >
          <label className={shield.label} htmlFor="trade-key">
            Your Twelve Data API key
          </label>
          <input id="trade-key" className={shield.input} type="password" autoComplete="off" spellCheck={false} value={keyInput} onChange={(event) => setKeyInput(event.target.value)} />
          <button type="submit" className={shield.button} disabled={!keyInput.trim()}>
            Keep the key in this browser
          </button>
          <p className={shield.note}>
            A free key comes from twelvedata.com. It is kept only in this browser, which asks Twelve Data directly: Nythra&apos;s server never sees
            the key or the prices. The data is your account&apos;s, under Twelve Data&apos;s terms; the free plan allows 8 requests a minute and 800 a day.
          </p>
        </form>
      ) : (
        <form className={shield.panelBody} onSubmit={load}>
          <div className={styles.row}>
            <div className={styles.field}>
              <label className={shield.label} htmlFor="trade-symbol">
                US stock symbol
              </label>
              <input id="trade-symbol" className={shield.input} value={symbol} placeholder="AAPL" spellCheck={false} autoCapitalize="characters" maxLength={10} onChange={(event) => setSymbol(event.target.value)} />
            </div>
            <div className={styles.field}>
              <label className={shield.label} htmlFor="trade-interval">
                Bars
              </label>
              <select id="trade-interval" className={shield.select} value={interval} onChange={(event) => setBarSize(event.target.value as Interval)}>
                <option value="5min">5-minute (about 3 months)</option>
                <option value="1day">Daily (about 4 years)</option>
              </select>
            </div>
            <button type="submit" className={shield.primaryButton} disabled={busy || !symbol.trim()}>
              {busy ? "Loading…" : "Load prices"}
            </button>
          </div>
          {source === "nythra" ? (
            <p className={shield.note}>
              Prices from Twelve Data through Nythra: up to {LIMITS.user.marketDataPerDay} loads a day per browser. Not live: the latest bars can be
              minutes old, and a series is reused for a few minutes (daily bars for an hour).
            </p>
          ) : (
            <p className={shield.note}>
              This browser asks Twelve Data with your key.{" "}
              <button
                type="button"
                className={shield.textButton}
                onClick={() => {
                  localStorage.removeItem(OWN_KEY_STORAGE);
                  setSavedKey(null);
                }}
              >
                Forget the key
              </button>
            </p>
          )}
        </form>
      )}
      {error && (
        <p className={shield.error} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/* ---------- One series ---------- */

function SeriesView({ series, onPlan }: { series: Series; onPlan: (plan: Plan, label: string) => void }) {
  const sessions = useMemo(() => (series.interval === "5min" ? sessionsOf(series) : []), [series]);
  const first = series.bars[0]!;
  const last = series.bars.at(-1)!;
  const full = sessions.filter(isFullSession).length;
  return (
    <section className={shield.panel} aria-label={`${series.symbol} analysis`} data-testid="trade-series">
      <h2 className={shield.sectionTitle}>
        {series.symbol} · {series.interval === "5min" ? "5-minute bars" : "daily bars"}
      </h2>
      <p className={shield.note}>
        {series.bars.length.toLocaleString("en-US")} bars from {first.date} to {last.date}
        {series.interval === "5min" ? `, ${sessions.length} sessions (${full} full)` : ""}. Source: {series.source}. Last close {price(last.close)}.
      </p>
      {series.notes.map((note) => (
        <p key={note} className={shield.note}>
          {note}
        </p>
      ))}
      {series.interval === "5min" ? <OrbView series={series} sessions={sessions} onPlan={onPlan} /> : <RsiView series={series} onPlan={onPlan} />}
    </section>
  );
}

function Select<T extends string | number>({ id, label, value, options, onChange }: { id: string; label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return (
    <div className={styles.field}>
      <label className={shield.label} htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className={shield.select}
        value={String(value)}
        onChange={(event) => {
          const found = options.find(([option]) => String(option) === event.target.value);
          if (found) onChange(found[0]);
        }}
      >
        {options.map(([option, text]) => (
          <option key={String(option)} value={String(option)}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

function OrbView({ series, sessions, onPlan }: { series: Series; sessions: ReturnType<typeof sessionsOf>; onPlan: (plan: Plan, label: string) => void }) {
  const [params, setParams] = useState<OrbParams>(ORB_DEFAULTS);
  const [machine, setMachine] = useState<{ params: OrbParams; result: TimeMachineResult | { error: string } } | null>(null);
  const [running, setRunning] = useState(false);
  const latest = useMemo(() => orbLatest(sessions, params), [sessions, params]);
  const history = useMemo(() => orbHistory(sessions, params), [sessions, params]);
  const simulated = machine && machine.params === params && !("error" in machine.result) ? machine.result : null;
  const verdict = verdictOf(history.trades.map((trade) => trade.r), simulated?.averageR ?? null);
  const set = (patch: Partial<OrbParams>) => setParams((before) => ({ ...before, ...patch }));
  const lastSession = sessions.at(-1);

  return (
    <>
      <h3 className={shield.sectionTitle}>Opening-range breakout</h3>
      <p className={shield.note}>
        The high and low of the first minutes make the range. The rule buys when a 5-minute bar closes above the range high, with the stop at the
        range&apos;s middle or low and the target a multiple of the risk (R). The stop is checked first; a trade still open at the close is sold
        there. Long trades only.
      </p>
      <div className={styles.fields}>
        <Select id="orb-range" label="Opening range" value={params.rangeMinutes} options={[[5, "5 minutes"], [15, "15 minutes"], [30, "30 minutes"]]} onChange={(rangeMinutes) => set({ rangeMinutes })} />
        <Select id="orb-stop" label="Stop" value={params.stop} options={[["mid", "Middle of the range"], ["low", "Range low"]]} onChange={(stop) => set({ stop })} />
        <Select id="orb-target" label="Target" value={params.targetR} options={[[1, "1R"], [1.5, "1.5R"], [2, "2R"], [3, "3R"]]} onChange={(targetR) => set({ targetR })} />
        <Select id="orb-last" label="No entries after" value={params.lastEntry} options={[["10:30", "10:30"], ["11:00", "11:00"], ["11:30", "11:30"], ["12:00", "12:00"], ["15:00", "15:00"]]} onChange={(lastEntry) => set({ lastEntry })} />
      </div>

      {lastSession && <PriceChart bars={lastSession.bars} levels={latest?.plan ? [["Entry", latest.plan.entry], ["Stop", latest.plan.stop], ["Target", latest.plan.target]] : []} label={`${series.symbol} on ${lastSession.date}, 5-minute closes`} />}

      {latest && (
        <div className={styles.plan} data-testid="orb-latest">
          {!latest.range || !latest.plan ? (
            <p>The latest session in the data ({latest.date}) has no complete opening range.</p>
          ) : latest.trade ? (
            <p>
              Latest session in the data ({latest.date}): range {price(latest.range.low)}–{price(latest.range.high)}. The rule bought at {price(latest.trade.entry)} at{" "}
              {latest.trade.entryAt} (stop {price(latest.trade.stop)}, target {price(latest.trade.target)}) and left at {latest.trade.exitAt} by its{" "}
              {OUTCOME[latest.trade.outcome].toLowerCase()}: {signedR(latest.trade.r)}.
            </p>
          ) : (
            <p>
              Latest session in the data ({latest.date}): range {price(latest.range.low)}–{price(latest.range.high)}, no close above the range before {params.lastEntry}. The
              plan if it breaks: entry above {price(latest.plan.entry)}, stop {price(latest.plan.stop)}, target {price(latest.plan.target)} ({params.targetR}R).
            </p>
          )}
          {latest.plan && (
            <button type="button" className={shield.button} onClick={() => onPlan(latest.trade ? { entry: latest.trade.entry, stop: latest.trade.stop, target: latest.trade.target } : latest.plan!, `${series.symbol} opening-range breakout, ${latest.date}`)}>
              Size this trade
            </button>
          )}
        </div>
      )}

      <History trades={history.trades} extra={`${history.sessions} full sessions, ${history.noTrade} without an entry.`} />

      <h3 className={shield.sectionTitle}>Time Machine</h3>
      <p className={shield.note}>
        Plays the same rule on 10,000 made-up days built from {series.symbol}&apos;s own 5-minute bars: each bar is a real bar from the same time of day
        (give or take 10 minutes) of a random past session. The days keep the stock&apos;s rhythm without repeating any real day. Needs at least {MIN_SESSIONS} full
        sessions; the same data and settings always give the same result (seed 19).
      </p>
      <button
        type="button"
        className={shield.primaryButton}
        disabled={running}
        onClick={async () => {
          setRunning(true);
          const result = await runTimeMachine(sessions, params);
          setMachine({ params, result });
          setRunning(false);
        }}
      >
        {running ? "Running 10,000 days…" : "Run Time Machine"}
      </button>
      {machine && machine.params === params && <MachineResult result={machine.result} />}
      <VerdictBox verdict={verdict} basis={simulated ? "the replay of past sessions and Time Machine" : "the replay of past sessions (run Time Machine to check it against 10,000 simulated days)"} />
    </>
  );
}

function MachineResult({ result }: { result: TimeMachineResult | { error: string } }) {
  if ("error" in result) {
    return (
      <p className={shield.error} role="alert">
        {result.error}
      </p>
    );
  }
  const trades = result.tradeDays || 1;
  return (
    <div data-testid="time-machine">
      <dl className={styles.stats}>
        <Stat label="Simulated days" value={result.replays.toLocaleString("en-US")} />
        <Stat label="Days with an entry" value={result.tradeDays.toLocaleString("en-US")} />
        <Stat label="Hit the target" value={percent(result.outcomes.target / trades)} />
        <Stat label="Hit the stop" value={percent(result.outcomes.stop / trades)} />
        <Stat label="Sold at the close" value={percent(result.outcomes.close / trades)} />
        <Stat label="Average per trade" value={signedR(result.averageR)} />
      </dl>
      {result.runs20 && (
        <p className={shield.note}>
          Over 20 trades in a row: typically {signedR(result.runs20.median)}, a bad run {signedR(result.runs20.low)}, a good run {signedR(result.runs20.high)}.{" "}
          {percent(result.runs20.losingShare)} of 20-trade runs ended below zero. Built from {result.sessionsUsed} real sessions.
        </p>
      )}
    </div>
  );
}

function RsiView({ series, onPlan }: { series: Series; onPlan: (plan: Plan, label: string) => void }) {
  const [params, setParams] = useState<RsiParams>(RSI_DEFAULTS);
  const latest = useMemo(() => rsiLatest(series, params), [series, params]);
  const history = useMemo(() => rsiHistory(series, params), [series, params]);
  const verdict = verdictOf(history.trades.map((trade) => trade.r), null);
  const set = (patch: Partial<RsiParams>) => setParams((before) => ({ ...before, ...patch }));
  const recent = series.bars.slice(-120);
  const values = rsi(series.bars.map((bar) => bar.close), params.period);
  const below = values.slice(-10).some((value) => value !== null && value < params.level);
  if (series.bars.length <= params.period + 1) {
    return <p className={shield.note}>The RSI needs more than {params.period + 1} daily bars; this data has {series.bars.length}.</p>;
  }

  return (
    <>
      <h3 className={shield.sectionTitle}>RSI bounce</h3>
      <p className={shield.note}>
        The 14-day RSI measures recent gains against losses (0–100). The rule buys at the close on the day RSI climbs back above the level after being
        below it (oversold), with the stop at the lowest low of the last {params.stopDays} days and the target a multiple of the risk (R). It sells at the
        close after {params.maxDays} days if neither is hit. One trade at a time; long trades only.
      </p>
      <div className={styles.fields}>
        <Select id="rsi-level" label="Oversold level" value={params.level} options={[[25, "25"], [30, "30"], [35, "35"]]} onChange={(level) => set({ level })} />
        <Select id="rsi-target" label="Target" value={params.targetR} options={[[1, "1R"], [1.5, "1.5R"], [2, "2R"], [3, "3R"]]} onChange={(targetR) => set({ targetR })} />
        <Select id="rsi-days" label="Sell after" value={params.maxDays} options={[[5, "5 days"], [10, "10 days"], [20, "20 days"]]} onChange={(maxDays) => set({ maxDays })} />
      </div>
      <PriceChart bars={recent} levels={latest?.plan ? [["Entry", latest.plan.entry], ["Stop", latest.plan.stop], ["Target", latest.plan.target]] : []} label={`${series.symbol}, daily closes, last ${recent.length} days`} />
      {latest && (
        <div className={styles.plan} data-testid="rsi-latest">
          <p>
            Last day in the data ({latest.date}): RSI {latest.rsi === null ? "not available" : latest.rsi.toFixed(1)}.{" "}
            {latest.signal && latest.plan
              ? `A signal: it rose back above ${params.level}. Plan: entry ${price(latest.plan.entry)}, stop ${price(latest.plan.stop)}, target ${price(latest.plan.target)} (${params.targetR}R).`
              : below
                ? `It was below ${params.level} in the last 10 days; a signal comes on a close that lifts it back above ${params.level}.`
                : `No signal: the rule waits for RSI to fall below ${params.level} and climb back.`}
          </p>
          {latest.signal && latest.plan && (
            <button type="button" className={shield.button} onClick={() => onPlan(latest.plan!, `${series.symbol} RSI bounce, ${latest.date}`)}>
              Size this trade
            </button>
          )}
        </div>
      )}
      <History trades={history.trades} extra={history.open ? "The last signal's trade is still open at the end of the data and is not counted." : ""} />
      <p className={shield.note}>Time Machine needs 5-minute bars; for daily bars the verdict rests on the replay alone.</p>
      <VerdictBox verdict={verdict} basis="the replay of past days" />
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function History({ trades, extra }: { trades: TradeRow[]; extra: string }) {
  const stats: Stats = statsOf(trades);
  return (
    <div data-testid="trade-history">
      <h3 className={shield.sectionTitle}>The rule on past data</h3>
      <dl className={styles.stats}>
        <Stat label="Trades" value={String(stats.trades)} />
        <Stat label="Winners" value={stats.trades ? percent(stats.winRate) : "–"} />
        <Stat label="Average per trade" value={stats.trades ? signedR(stats.averageR) : "–"} />
        <Stat label="Total" value={stats.trades ? signedR(stats.totalR) : "–"} />
        <Stat label="Deepest drop" value={stats.trades ? `${stats.maxDrawdownR.toFixed(2)}R` : "–"} />
      </dl>
      {extra && <p className={shield.note}>{extra}</p>}
      {trades.length > 0 && (
        <div className={shield.tableWrap}>
          <table className={shield.table}>
            <caption className={shield.tableName}>Last {Math.min(15, trades.length)} trades (R = result in units of the planned risk)</caption>
            <thead>
              <tr>
                <th>Day</th>
                <th>Entry</th>
                <th className={shield.number}>Price</th>
                <th className={shield.number}>Stop</th>
                <th>Exit</th>
                <th className={shield.number}>Result</th>
              </tr>
            </thead>
            <tbody>
              {trades
                .slice(-15)
                .reverse()
                .map((trade) => (
                  <tr key={`${trade.date}-${trade.entryAt}`}>
                    <td>{trade.date}</td>
                    <td>{trade.entryAt === trade.date ? "close" : trade.entryAt}</td>
                    <td className={shield.number}>{price(trade.entry)}</td>
                    <td className={shield.number}>{price(trade.stop)}</td>
                    <td>
                      {OUTCOME[trade.outcome]} {trade.exitAt}
                    </td>
                    <td className={shield.number}>{signedR(trade.r)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function VerdictBox({ verdict, basis }: { verdict: Verdict; basis: string }) {
  const tone = verdict.tone === "edge" ? styles.edge : verdict.tone === "loss" ? styles.loss : "";
  return (
    <p className={`${styles.verdict} ${tone}`} data-testid="trade-verdict" data-tone={verdict.tone}>
      <b>Verdict, from {basis}</b>
      {verdict.text}
    </p>
  );
}

/** Closing prices as a line, with the plan's levels. */
function PriceChart({ bars, levels, label }: { bars: { close: number; high: number; low: number }[]; levels: [string, number][]; label: string }) {
  if (bars.length < 2) return null;
  const width = 680;
  const height = 220;
  const pad = { left: 8, right: 74, top: 12, bottom: 12 };
  const values = [...bars.flatMap((bar) => [bar.high, bar.low]), ...levels.map(([, value]) => value)];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (index: number) => pad.left + (index / (bars.length - 1)) * (width - pad.left - pad.right);
  const y = (value: number) => pad.top + (1 - (value - min) / span) * (height - pad.top - pad.bottom);
  const line = bars.map((bar, index) => `${index ? "L" : "M"}${x(index).toFixed(1)} ${y(bar.close).toFixed(1)}`).join(" ");
  return (
    <figure className={styles.chart}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        <rect x="0" y="0" width={width} height={height} rx="12" fill="#0b0812" />
        {levels.map(([name, value]) => (
          <g key={name}>
            <line x1={pad.left} x2={width - pad.right} y1={y(value)} y2={y(value)} stroke={name === "Stop" ? "#ff9a9a" : name === "Target" ? "#96dcaa" : "#b9a6f0"} strokeDasharray="4 4" strokeWidth="1" />
            <text x={width - pad.right + 6} y={y(value) + 4} fill="#a79fb8" fontSize="12" fontFamily="monospace">
              {name}
            </text>
          </g>
        ))}
        <path d={line} fill="none" stroke="#ede8f5" strokeWidth="1.6" />
      </svg>
      <figcaption className={shield.note}>{label}</figcaption>
    </figure>
  );
}

/* ---------- Position size ---------- */

function SizingPanel({ plan }: { plan: { plan: Plan; label: string } | null }) {
  const [form, setForm] = useState({
    capital: "10000",
    riskPercent: "1",
    dailyLossPercent: "2",
    lostToday: "0",
    entry: plan ? plan.plan.entry.toFixed(2) : "",
    stop: plan ? plan.plan.stop.toFixed(2) : "",
  });
  const filled = form.entry.trim() !== "" && form.stop.trim() !== "";
  const result = filled
    ? sizePosition({
        capital: Number(form.capital),
        riskPercent: Number(form.riskPercent),
        dailyLossPercent: Number(form.dailyLossPercent),
        lostToday: Number(form.lostToday || 0),
        entry: Number(form.entry),
        stop: Number(form.stop),
      })
    : null;
  const field = (name: keyof typeof form, label: string) => (
    <div className={styles.field}>
      <label className={shield.label} htmlFor={`size-${name}`}>
        {label}
      </label>
      <input id={`size-${name}`} className={shield.input} inputMode="decimal" value={form[name]} onChange={(event) => setForm((before) => ({ ...before, [name]: event.target.value }))} />
    </div>
  );
  return (
    <section className={shield.panel} aria-label="Position size and risk check" data-testid="trade-sizing">
      <h2 className={shield.sectionTitle}>Position size and risk check</h2>
      <p className={shield.note}>
        {plan ? `From: ${plan.label}. ` : ""}Your limits decide the size: the most to lose on one trade and in one day, as a percent of your capital. Kept on
        this page only.
      </p>
      <div className={styles.fields}>
        {field("capital", "Capital ($)")}
        {field("riskPercent", "Risk per trade (%)")}
        {field("dailyLossPercent", "Daily loss limit (%)")}
        {field("lostToday", "Lost today ($)")}
        {field("entry", "Entry price")}
        {field("stop", "Stop price")}
      </div>
      {result && (
        <div className={shield.panelBody} data-testid="sizing-result">
          <span className={result.verdict === "PASS" ? styles.pass : styles.block}>{result.verdict}</span>
          {result.verdict === "PASS" && (
            <dl className={styles.stats}>
              <Stat label="Shares" value={result.shares.toLocaleString("en-US")} />
              <Stat label="Position" value={`$${price(result.positionValue)}`} />
              <Stat label="Loss at the stop" value={`$${price(result.riskDollars)}`} />
              <Stat label="Risk per share" value={`$${price(result.riskPerShare)}`} />
            </dl>
          )}
          <ul className={styles.reasons}>
            {result.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/* ---------- SEC filings ---------- */

let tickerList: TickerList | null = null;

async function getJson<T>(path: string): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const response = await fetch(`/api${path}`, { credentials: "same-origin" });
    const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!response.ok || !data) return { ok: false, error: data?.error ?? `The request failed (${response.status}).` };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Nythra could not be reached. Check your connection." };
  }
}

async function getBytes(path: string): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: string }> {
  try {
    const response = await fetch(`/api${path}`, { credentials: "same-origin" });
    if (!response.ok) {
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      return { ok: false, error: data?.error ?? `The request failed (${response.status}).` };
    }
    return { ok: true, bytes: new Uint8Array(await response.arrayBuffer()) };
  } catch {
    return { ok: false, error: "Nythra could not be reached. Check your connection." };
  }
}

function FilingsPanel({ symbol }: { symbol: string }) {
  const [ticker, setTicker] = useState(symbol);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ name: string; cik: string; rows: QuarterRow[]; eightKs: EightK[] } | null>(null);

  async function load(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    if (!tickerList) {
      const list = await getJson<TickerList>("/trade/sec/tickers");
      if (!list.ok) {
        setBusy(false);
        return setError(list.error);
      }
      tickerList = list.data;
    }
    const company = findCompany(tickerList, ticker);
    if (!company) {
      setBusy(false);
      return setError(`SEC has no company with the ticker ${ticker.trim().toUpperCase()}. Funds and foreign companies may file elsewhere.`);
    }
    const [facts, filings] = await Promise.all([getJson<CompanyFacts>(`/trade/sec/facts?cik=${company.cik}`), getJson<Submissions>(`/trade/sec/filings?cik=${company.cik}`)]);
    setBusy(false);
    if (!facts.ok && !filings.ok) return setError(facts.error);
    setResult({
      name: company.name,
      cik: company.cik,
      rows: facts.ok ? quarterlyFigures(facts.data).rows : [],
      eightKs: filings.ok ? recentEightKs(filings.data, company.cik) : [],
    });
  }

  const figure = (value: { value: number; derived: boolean } | null, format: (n: number) => string) => (value ? `${format(value.value)}${value.derived ? "*" : ""}` : "–");
  const anyDerived = result?.rows.some((row) => row.revenue?.derived || row.netIncome?.derived);

  return (
    <section className={shield.panel} aria-label="Company filings (SEC)">
      <h2 className={shield.sectionTitle}>Company filings (SEC)</h2>
      <form className={styles.row} onSubmit={load}>
        <div className={styles.field}>
          <label className={shield.label} htmlFor="sec-ticker">
            Ticker
          </label>
          <input id="sec-ticker" className={shield.input} value={ticker} placeholder="AAPL" spellCheck={false} maxLength={10} onChange={(event) => setTicker(event.target.value)} />
        </div>
        <button type="submit" className={shield.button} disabled={busy || !ticker.trim()}>
          {busy ? "Loading…" : "Load filings"}
        </button>
      </form>
      <p className={shield.note}>Quarterly revenue, profit and earnings per share as reported to the SEC (EDGAR), and the latest 8-K reports.</p>
      {error && (
        <p className={shield.error} role="alert">
          {error}
        </p>
      )}
      {result && (
        <div className={shield.panelBody} data-testid="sec-result">
          <p>
            <a className={shield.link} href={secCompanyUrl(result.cik)} target="_blank" rel="noreferrer">
              {result.name}
            </a>{" "}
            <span className={styles.muted}>CIK {result.cik}</span>
          </p>
          {result.rows.length ? (
            <div className={shield.tableWrap}>
              <table className={shield.table}>
                <caption className={shield.tableName}>Quarters, newest first</caption>
                <thead>
                  <tr>
                    <th>Quarter ended</th>
                    <th className={shield.number}>Revenue</th>
                    <th className={shield.number}>Net income</th>
                    <th className={shield.number}>EPS (diluted)</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => (
                    <tr key={row.end}>
                      <td>{row.end}</td>
                      <td className={shield.number}>{figure(row.revenue, usd)}</td>
                      <td className={shield.number}>{figure(row.netIncome, usd)}</td>
                      <td className={shield.number}>{figure(row.eps, (n) => `$${n.toFixed(2)}`)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={shield.note}>No quarterly figures in a form Trade Lab reads.</p>
          )}
          {anyDerived && <p className={shield.note}>* Worked out as the full year minus the other three quarters: companies often report the last quarter only inside the year.</p>}
          {result.eightKs.length > 0 && (
            <>
              <h3 className={shield.sectionTitle}>Latest 8-K reports</h3>
              <ul className={styles.filings}>
                {result.eightKs.map((report) => (
                  <li key={report.url}>
                    <span>
                      {report.date}: {report.items.filter((item) => item.code !== "9.01").map((item) => item.meaning).join("; ") || "Exhibits"}
                    </span>
                    <a className={shield.link} href={report.url} target="_blank" rel="noreferrer">
                      Read on sec.gov
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}

/* ---------- House members' trade reports ---------- */

const indexCache = new Map<number, PtrFiling[]>();

function CongressPanel({ symbol }: { symbol: string }) {
  const thisYear = new Date().getUTCFullYear();
  const [year, setYear] = useState(thisYear);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filings, setFilings] = useState<PtrFiling[] | null>(null);
  const [open, setOpen] = useState<{ filing: PtrFiling; transactions: PtrTransaction[] | null; error: string | null } | null>(null);

  async function load(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setOpen(null);
    let list = indexCache.get(year);
    if (!list) {
      const zip = await getBytes(`/trade/house/index?year=${year}`);
      if (!zip.ok) {
        setBusy(false);
        return setError(zip.error);
      }
      const xml = await unzipIndex(zip.bytes).catch(() => null);
      if (!xml) {
        setBusy(false);
        return setError("The House Clerk's index could not be read.");
      }
      list = parseHouseIndex(xml);
      indexCache.set(year, list);
    }
    setBusy(false);
    setFilings(searchFilings(list, query));
  }

  async function read(filing: PtrFiling) {
    setOpen({ filing, transactions: null, error: null });
    const pdf = await getBytes(`/trade/house/ptr?year=${filing.year}&id=${filing.docId}`);
    if (!pdf.ok) return setOpen({ filing, transactions: null, error: pdf.error });
    const text = await pdfCells(pdf.bytes).catch(() => null);
    if (!text) return setOpen({ filing, transactions: null, error: "This report is a scan of a paper form: it has no text Trade Lab can read. Open the original PDF." });
    const parsed = parsePtr(text);
    setOpen({ filing, transactions: parsed.transactions, error: parsed.transactions.length ? null : "No transactions could be read from this report. Open the original PDF." });
  }

  return (
    <section className={shield.panel} aria-label="House members' trade reports">
      <h2 className={shield.sectionTitle}>House members&apos; trade reports</h2>
      <p className={shield.note}>
        Members of the House report stock trades in Periodic Transaction Reports, up to 45 days after the trade, with amounts as ranges. From the House
        Clerk&apos;s public disclosure files; the Senate is not included.
      </p>
      <form className={styles.row} onSubmit={load}>
        <Select id="house-year" label="Year" value={year} options={[thisYear, thisYear - 1, thisYear - 2].map((option) => [option, String(option)] as [number, string])} onChange={setYear} />
        <div className={styles.field}>
          <label className={shield.label} htmlFor="house-name">
            Member name or state (optional)
          </label>
          <input id="house-name" className={shield.input} value={query} placeholder="e.g. Smith, or CA" onChange={(event) => setQuery(event.target.value)} />
        </div>
        <button type="submit" className={shield.button} disabled={busy}>
          {busy ? "Loading…" : "Find reports"}
        </button>
      </form>
      {error && (
        <p className={shield.error} role="alert">
          {error}
        </p>
      )}
      {filings && (
        <div data-testid="house-list">
          <p className={shield.note}>
            {filings.length} report{filings.length === 1 ? "" : "s"}
            {filings.length > 40 ? ", newest 40 shown" : ""}.
          </p>
          <ul className={styles.filings}>
            {filings.slice(0, 40).map((filing) => (
              <li key={filing.docId}>
                <span>
                  {filing.name} <span className={styles.muted}>{filing.state}</span> · filed {filing.date}
                </span>
                <button type="button" className={shield.textButton} onClick={() => void read(filing)}>
                  Read
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {open && (
        <div className={shield.panelBody} data-testid="house-report">
          <h3 className={shield.sectionTitle}>
            {open.filing.name}, filed {open.filing.date}
          </h3>
          <p className={shield.note}>
            <a className={shield.link} href={ptrPdfUrl(open.filing)} target="_blank" rel="noreferrer">
              Original PDF
            </a>{" "}
            · read by Trade Lab as best it can; the PDF is the record.
          </p>
          {!open.transactions && !open.error && <p className={shield.note}>Reading…</p>}
          {open.error && (
            <p className={shield.error} role="alert">
              {open.error}
            </p>
          )}
          {open.transactions && open.transactions.length > 0 && (
            <div className={shield.tableWrap}>
              <table className={shield.table}>
                <caption className={shield.tableName}>{symbol ? `Rows with ${symbol} are marked.` : "Transactions"}</caption>
                <thead>
                  <tr>
                    <th>Traded</th>
                    <th>Asset</th>
                    <th>Type</th>
                    <th>Amount</th>
                    <th>Owner</th>
                  </tr>
                </thead>
                <tbody>
                  {open.transactions.map((row, index) => (
                    <tr key={index} className={symbol && row.ticker === symbol ? styles.mark : undefined}>
                      <td>{row.date}</td>
                      <td>{row.ticker ?? row.asset.slice(0, 48)}</td>
                      <td>{row.type}</td>
                      <td>{row.amount}</td>
                      <td>{row.owner ?? "Member"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
