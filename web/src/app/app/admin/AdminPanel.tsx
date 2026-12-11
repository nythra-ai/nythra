"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { AdminOverview, AdminTestAiResponse, AdminTestSearchResponse, CostRow } from "@nythra/shared";
import { apiGet, apiPost } from "@/lib/api";
import { refreshStatus } from "@/lib/status";
import styles from "../app.module.css";
import { AdminReports } from "./AdminReports";

type State = { kind: "loading" } | { kind: "denied" } | { kind: "error"; message: string } | { kind: "ready"; data: AdminOverview };

/** Small amounts need more digits: a Haiku call costs a fraction of a cent. */
export function usd(value: number): string {
  if (value === 0) return "$0";
  if (value >= 1) return `$${value.toFixed(2)}`;
  return `$${value < 0.01 ? value.toFixed(6) : value.toFixed(4)}`;
}

const MODE_LABEL = { normal: "Normal", cheaper: "Cheaper model (80%+ of budget)", "low-power": "Low-power (budget spent)" } as const;

function CostTable({ title, rows, testId }: { title: string; rows: CostRow[]; testId: string }) {
  return (
    <div className={styles.tableWrap}>
      <h3 className={styles.tableTitle}>{title}</h3>
      {rows.length === 0 ? (
        <p className={styles.muted}>No calls yet.</p>
      ) : (
        <table className={styles.table} data-testid={testId}>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Calls</th>
              <th scope="col">Tokens in / out</th>
              <th scope="col">Cost</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <td>{row.key}</td>
                <td>{row.calls}</td>
                <td>
                  {row.tokensIn} / {row.tokensOut}
                </td>
                <td>{usd(row.costUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function AdminPanel() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("Say hello in five words.");
  const [aiResult, setAiResult] = useState<AdminTestAiResponse | null>(null);
  const [query, setQuery] = useState("");
  const [searchResult, setSearchResult] = useState<AdminTestSearchResponse | null>(null);

  const load = useCallback(async () => {
    const result = await apiGet<AdminOverview>("/admin/overview");
    if (result.ok) setState({ kind: "ready", data: result.data });
    else if (result.status === 404 || result.status === 401) setState({ kind: "denied" });
    else setState({ kind: "error", message: result.error });
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiGet<AdminOverview>("/admin/overview").then((result) => {
      if (cancelled) return;
      if (result.ok) setState({ kind: "ready", data: result.data });
      else if (result.status === 404 || result.status === 401) setState({ kind: "denied" });
      else setState({ kind: "error", message: result.error });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function togglePause(paused: boolean) {
    setBusy("pause");
    setError(null);
    const result = await apiPost("/admin/pause", { paused });
    setBusy(null);
    if (!result.ok) return setError(result.error);
    await Promise.all([load(), refreshStatus()]);
  }

  async function testAi(event: React.FormEvent) {
    event.preventDefault();
    setBusy("ai");
    setError(null);
    setAiResult(null);
    const result = await apiPost<AdminTestAiResponse>("/admin/test-ai", { prompt });
    setBusy(null);
    if (!result.ok) return setError(result.error);
    setAiResult(result.data);
    await Promise.all([load(), refreshStatus()]);
  }

  async function testSearch(event: React.FormEvent) {
    event.preventDefault();
    setBusy("search");
    setError(null);
    setSearchResult(null);
    const result = await apiPost<AdminTestSearchResponse>("/admin/test-search", { query });
    setBusy(null);
    if (!result.ok) return setError(result.error);
    setSearchResult(result.data);
    await load();
  }

  if (state.kind === "loading") return <p className={styles.muted}>Loading…</p>;
  if (state.kind === "denied") return <p className={styles.lead}>This page is not available.</p>;
  if (state.kind === "error") {
    return (
      <p className={styles.formError} role="alert">
        {state.message}
      </p>
    );
  }

  const { data } = state;
  const share = data.budget.limitUsd > 0 ? ((data.budget.spentUsd + data.budget.reservedUsd) / data.budget.limitUsd) * 100 : 100;

  return (
    <>
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}

      <section className={styles.card} aria-labelledby="pause-title">
        <div className={styles.cardHead}>
          <h2 id="pause-title">Service</h2>
          {data.paused ? (
            <Link href="/app/guardian" className={styles.button} data-testid="propose-unpause">
              Unpause (needs guardians)
            </Link>
          ) : (
            <button type="button" className={styles.dangerButton} disabled={busy !== null} onClick={() => togglePause(true)}>
              Pause
            </button>
          )}
        </div>
        <dl className={styles.rows}>
          <div className={styles.row}>
            <dt>State</dt>
            <dd data-testid="admin-state" className={data.paused ? styles.bad : styles.good}>
              {data.paused
                ? data.pausedAt
                  ? `Paused since ${new Date(data.pausedAt).toLocaleString("en")}`
                  : "Paused"
                : "Running"}
            </dd>
          </div>
          <div className={styles.row}>
            <dt>Model mode</dt>
            <dd data-testid="admin-mode">{MODE_LABEL[data.mode]}</dd>
          </div>
        </dl>
        <p className={styles.cardText}>
          Pause stops every AI call and web search at once, by any one admin. Sign-in emails keep working. Unpausing, and
          other dangerous changes (budget and quotas, provider keys, deleting someone&apos;s data, the admin list), go
          through the <Link href="/app/guardian" className={styles.textLink}>guardians</Link>.
        </p>
      </section>

      <AdminReports />

      <section className={styles.card} aria-labelledby="budget-title">
        <div className={styles.cardHead}>
          <h2 id="budget-title">AI budget today ({data.budget.day} UTC)</h2>
        </div>
        <dl className={styles.rows}>
          <div className={styles.row}>
            <dt>Spent</dt>
            <dd data-testid="admin-spent">
              {usd(data.budget.spentUsd)} of {usd(data.budget.limitUsd)} ({share.toFixed(1)}%)
            </dd>
          </div>
          <div className={styles.row}>
            <dt>Held for running calls</dt>
            <dd>{usd(data.budget.reservedUsd)}</dd>
          </div>
          <div className={styles.row}>
            <dt>Last 30 days</dt>
            <dd>{usd(data.last30Days.totalUsd)}</dd>
          </div>
        </dl>
        <CostTable title="Today by feature" rows={data.today.byFeature} testId="admin-today-feature" />
        <CostTable title="Today by model" rows={data.today.byModel} testId="admin-today-model" />
        <CostTable title="30 days by feature" rows={data.last30Days.byFeature} testId="admin-30-feature" />
        <CostTable title="30 days by model" rows={data.last30Days.byModel} testId="admin-30-model" />
      </section>

      <section className={styles.card} aria-labelledby="usage-title">
        <div className={styles.cardHead}>
          <h2 id="usage-title">Usage</h2>
        </div>
        <dl className={styles.rows}>
          <div className={styles.row}>
            <dt>Web search ({data.tavily.month})</dt>
            <dd data-testid="admin-tavily">
              {data.tavily.used} of {data.tavily.limit} credits · {data.tavily.cacheEntries} cached
            </dd>
          </div>
          <div className={styles.row}>
            <dt>Emails today</dt>
            <dd>
              {data.emailsToday.sent} of {data.emailsToday.limit}
            </dd>
          </div>
          <div className={styles.row}>
            <dt>People</dt>
            <dd data-testid="admin-users">
              {data.users.total} accounts · {data.users.activeToday} active today · {data.users.active7Days} in 7 days
            </dd>
          </div>
        </dl>
      </section>

      <section className={styles.card} aria-labelledby="test-title">
        <div className={styles.cardHead}>
          <h2 id="test-title">Test the gateway</h2>
        </div>
        <p className={styles.cardText}>
          Real calls through the same path as every feature: pause, quota, budget, ledger. They use your own message
          quota and are recorded as &quot;admin.test&quot;.
        </p>
        <form className={styles.form} onSubmit={testAi}>
          <label className={styles.label} htmlFor="test-prompt">
            Prompt
          </label>
          <input
            id="test-prompt"
            className={styles.input}
            maxLength={500}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
          />
          <button type="submit" className={styles.primaryButton} disabled={busy !== null || !prompt.trim()}>
            {busy === "ai" ? "Calling…" : "Run AI call"}
          </button>
        </form>
        {aiResult && (
          <dl className={styles.rows} data-testid="admin-ai-result">
            <div className={styles.row}>
              <dt>Answer</dt>
              <dd>{aiResult.text}</dd>
            </div>
            <div className={styles.row}>
              <dt>Model</dt>
              <dd data-testid="admin-ai-model">
                {aiResult.model} · {MODE_LABEL[aiResult.mode]}
              </dd>
            </div>
            <div className={styles.row}>
              <dt>Tokens · cost</dt>
              <dd data-testid="admin-ai-cost">
                {aiResult.tokensIn} in / {aiResult.tokensOut} out · {usd(aiResult.costUsd)}
              </dd>
            </div>
          </dl>
        )}

        <form className={styles.form} onSubmit={testSearch}>
          <label className={styles.label} htmlFor="test-query">
            Search query
          </label>
          <input
            id="test-query"
            className={styles.input}
            maxLength={300}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="submit" className={styles.primaryButton} disabled={busy !== null || !query.trim()}>
            {busy === "search" ? "Searching…" : "Run search"}
          </button>
        </form>
        {searchResult && (
          <div data-testid="admin-search-result">
            <p className={styles.cardText}>
              {searchResult.cached ? "From the 24-hour cache (no credits used)." : `Live search, ${searchResult.credits} credit used.`}
            </p>
            <ul className={styles.sessionList}>
              {searchResult.results.map((item) => (
                <li key={item.url} className={styles.sessionItem}>
                  <a className={styles.textLink} href={item.url} target="_blank" rel="noopener noreferrer">
                    {item.title || item.url}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </>
  );
}
