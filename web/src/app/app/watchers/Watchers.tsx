"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { WATCHER_KIND_LABELS } from "@nythra/shared";
import type { MeResponse, TaskResponse, WatcherKind, WatcherResponse, WatcherSchedule, WatcherSummary, WatchersResponse } from "@nythra/shared";
import { apiGet, apiSend } from "@/lib/api";
import { EventCard } from "../inbox/EventCard";
import { TaskView } from "../tasks/Tasks";
import styles from "./watchers.module.css";

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" }) : "never");
const STATUS: Record<WatcherSummary["status"], string> = { active: "Active", paused: "Paused", failing: "Paused after failures" };

export function Watchers({ embedded = false }: { embedded?: boolean } = {}) {
  const params = useSearchParams();
  const id = params.get("id");
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    apiGet<MeResponse>("/me").then((result) => setSignedIn(result.ok ? Boolean(result.data.user) : false));
  }, []);
  if (signedIn === null) return null;
  const base = embedded ? "/features/watchers" : "/app/watchers";
  return id ? <WatcherDetail key={id} id={id} listPath={base} /> : <WatcherList base={base} embedded={embedded} />;
}

function WatcherList({ base, embedded }: { base: string; embedded: boolean }) {
  const [data, setData] = useState<WatchersResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Embedded on its feature page, a new watcher's plan opens right here.
  const [taskId, setTaskId] = useState<string | null>(null);
  useEffect(() => {
    apiGet<WatchersResponse>("/watchers").then((result) => (result.ok ? setData(result.data) : setError(result.error)));
  }, []);
  const active = data?.watchers.filter((watcher) => watcher.status === "active").length ?? 0;
  return (
    <div className={styles.page}>
      {!embedded && (
        <>
          <h1 className={styles.title}>Watchers</h1>
          <p className={styles.lead}>
            A watcher checks a page, the news on a topic, or competitors&apos; pages every day or week, and tells you only when something
            meaningful changed: dates, counters and ads are ignored. Changes go to your <Link href="/app/inbox" className={styles.link}>inbox</Link>.
            It follows robots.txt and your site permissions.
          </p>
        </>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {data && (
        <>
          <p className={styles.note} data-testid="watcher-count">
            {active} of {data.limit} active watchers
          </p>
          <ul className={styles.list} data-testid="watcher-list">
            {data.watchers.map((watcher) => (
              <li key={watcher.id}>
                <Link href={`${base}?id=${watcher.id}`} className={styles.card} data-testid="watcher-card">
                  <span className={styles.cardTitle}>{watcher.name}</span>
                  <span className={styles.meta}>
                    <span className={watcher.status === "active" ? styles.badgeOn : styles.badgeOff}>{STATUS[watcher.status]}</span>
                    {WATCHER_KIND_LABELS[watcher.kind]} · {watcher.schedule} · last check {when(watcher.lastRunAt)}
                  </span>
                  {watcher.lastResult && <span className={styles.note}>{watcher.lastResult}</span>}
                </Link>
              </li>
            ))}
          </ul>
          {taskId ? (
            <TaskView key={taskId} id={taskId} embedded />
          ) : active < data.limit ? (
            <NewWatcher onPlanned={embedded ? setTaskId : undefined} />
          ) : (
            <p className={styles.note}>You have {data.limit} active watchers, the most at once. Pause or delete one to add another.</p>
          )}
        </>
      )}
    </div>
  );
}

/** Ready-made watchers. A preset only fills the form; the plan is still shown before anything runs. */
export const WATCHER_PRESETS = {
  "post-quantum": { label: "Post-quantum news", kind: "news", topic: "post-quantum cryptography", urls: "", name: "Post-quantum news", schedule: "weekly" },
  "nist-pqc": {
    label: "NIST post-quantum updates",
    kind: "page",
    topic: "",
    urls: "https://csrc.nist.gov/projects/post-quantum-cryptography/news",
    name: "NIST post-quantum updates",
    schedule: "weekly",
  },
} as const satisfies Record<string, { label: string; kind: WatcherKind; topic: string; urls: string; name: string; schedule: WatcherSchedule }>;
export type WatcherPreset = keyof typeof WATCHER_PRESETS;

function NewWatcher({ onPlanned }: { onPlanned?: (id: string) => void }) {
  const router = useRouter();
  const params = useSearchParams();
  const initial = WATCHER_PRESETS[params.get("preset") as WatcherPreset] ?? null;
  const [kind, setKind] = useState<WatcherKind>(initial?.kind ?? "page");
  const [urls, setUrls] = useState<string>(initial?.urls ?? "");
  const [selector, setSelector] = useState("");
  const [topic, setTopic] = useState<string>(initial?.topic ?? "");
  const [name, setName] = useState<string>(initial?.name ?? "");
  const [schedule, setSchedule] = useState<WatcherSchedule>(initial?.schedule ?? "daily");
  function applyPreset(id: WatcherPreset) {
    const preset = WATCHER_PRESETS[id];
    setKind(preset.kind);
    setUrls(preset.urls);
    setTopic(preset.topic);
    setName(preset.name);
    setSchedule(preset.schedule);
    setSelector("");
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function plan(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const watcher =
      kind === "news"
        ? { kind, topic, schedule, name: name || undefined }
        : { kind, urls: urls.split(/[\s,]+/).filter(Boolean), selector: selector || undefined, schedule, name: name || undefined };
    const result = await apiSend<TaskResponse>("POST", "/tasks", { kind: "watcher", watcher });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (onPlanned) onPlanned(result.data.task.id);
    else router.push(`/app/tasks?id=${result.data.task.id}`);
  }

  return (
    <form className={styles.panel} onSubmit={plan} aria-label="New watcher">
      <h2 className={styles.sectionTitle}>New watcher</h2>
      <div className={styles.presets}>
        <span className={styles.label}>Start from</span>
        {(Object.keys(WATCHER_PRESETS) as WatcherPreset[]).map((id) => (
          <button key={id} type="button" className={styles.presetButton} onClick={() => applyPreset(id)}>
            {WATCHER_PRESETS[id].label}
          </button>
        ))}
      </div>
      <fieldset className={styles.kinds}>
        <legend className={styles.label}>What to watch</legend>
        {(Object.keys(WATCHER_KIND_LABELS) as WatcherKind[]).map((option) => (
          <label key={option} className={styles.radio}>
            <input type="radio" name="kind" value={option} checked={kind === option} onChange={() => setKind(option)} />
            {WATCHER_KIND_LABELS[option]}
          </label>
        ))}
      </fieldset>
      {kind === "news" ? (
        <>
          <label className={styles.label} htmlFor="watch-topic">
            Topic
          </label>
          <input id="watch-topic" className={styles.input} value={topic} maxLength={120} onChange={(event) => setTopic(event.target.value)} placeholder="heat pumps in Europe" />
        </>
      ) : (
        <>
          <label className={styles.label} htmlFor="watch-urls">
            {kind === "page" ? "Page address" : "Page addresses (2 to 5, one per line)"}
          </label>
          {kind === "page" ? (
            <input id="watch-urls" className={styles.input} value={urls} onChange={(event) => setUrls(event.target.value)} placeholder="https://example.com/pricing" />
          ) : (
            <textarea id="watch-urls" className={styles.textarea} rows={4} value={urls} onChange={(event) => setUrls(event.target.value)} />
          )}
          <label className={styles.label} htmlFor="watch-selector">
            Only this part of the page (optional CSS selector, for example #pricing or .changelog)
          </label>
          <input id="watch-selector" className={styles.input} value={selector} maxLength={120} onChange={(event) => setSelector(event.target.value)} />
        </>
      )}
      <label className={styles.label} htmlFor="watch-name">
        Name (optional)
      </label>
      <input id="watch-name" className={styles.input} value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
      <label className={styles.label} htmlFor="watch-schedule">
        How often
      </label>
      <select id="watch-schedule" className={styles.input} value={schedule} onChange={(event) => setSchedule(event.target.value as WatcherSchedule)}>
        <option value="daily">Every day</option>
        <option value="weekly">Every week</option>
      </select>
      <button type="submit" className={styles.primaryButton} disabled={busy}>
        {busy ? "Planning…" : "Plan the watcher"}
      </button>
      <p className={styles.note}>You see the plan first. Nothing is read until you approve it.</p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function WatcherDetail({ id, listPath }: { id: string; listPath: string }) {
  const router = useRouter();
  const [data, setData] = useState<WatcherResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  const load = useCallback(async () => {
    const result = await apiGet<WatcherResponse>(`/watchers/${encodeURIComponent(id)}`);
    if (result.ok) setData(result.data);
    else setError(result.error);
  }, [id]);
  useEffect(() => {
    let cancelled = false;
    apiGet<WatcherResponse>(`/watchers/${encodeURIComponent(id)}`).then((result) => {
      if (cancelled) return;
      if (result.ok) setData(result.data);
      else setError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function act(name: string, method: "POST" | "PATCH" | "DELETE", path: string, body: unknown = {}) {
    setBusy(name);
    setError(null);
    const result = await apiSend(method, path, body);
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (method === "DELETE") {
      router.push(listPath);
      return;
    }
    await load();
    // A check runs in the background: look again shortly.
    if (name === "check") setTimeout(() => void load(), 4000);
  }

  if (!data) return <p className={styles.note}>{error ?? "Loading…"}</p>;
  const { watcher, events } = data;
  const base = `/watchers/${encodeURIComponent(watcher.id)}`;
  return (
    <div className={styles.page} data-testid="watcher-view" data-status={watcher.status}>
      <p className={styles.back}>
        <Link href={listPath}>← All watchers</Link>
      </p>
      <h1 className={styles.title}>{watcher.name}</h1>
      <dl className={styles.facts}>
        <div>
          <dt>Watches</dt>
          <dd>{"topic" in watcher.config ? `News on “${watcher.config.topic}”` : watcher.config.urls.join(", ")}{"selector" in watcher.config && watcher.config.selector ? ` (only “${watcher.config.selector}”)` : ""}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd data-testid="watcher-status">{STATUS[watcher.status]}</dd>
        </div>
        <div>
          <dt>Checks</dt>
          <dd>
            {watcher.schedule === "daily" ? "Every day" : "Every week"} · last {when(watcher.lastRunAt)} · next {watcher.status === "active" ? when(watcher.nextRunAt) : "when resumed"}
          </dd>
        </div>
        <div>
          <dt>Last result</dt>
          <dd data-testid="watcher-last-result">{watcher.lastResult ?? "–"}</dd>
        </div>
      </dl>
      <div className={styles.actions}>
        {watcher.status === "active" ? (
          <>
            <button type="button" className={styles.primaryButton} disabled={busy !== null} onClick={() => act("check", "POST", `${base}/check`)}>
              {busy === "check" ? "Starting…" : "Check now"}
            </button>
            <button type="button" className={styles.button} disabled={busy !== null} onClick={() => act("pause", "POST", `${base}/pause`)}>
              Pause
            </button>
          </>
        ) : (
          <button type="button" className={styles.primaryButton} disabled={busy !== null} onClick={() => act("resume", "POST", `${base}/resume`)}>
            Resume
          </button>
        )}
<p className={styles.note}>Changes appear in your inbox, in this browser.</p>
        {confirm ? (
          <span className={styles.confirm} role="group" aria-label="Delete this watcher?">
            Delete this watcher and its history?
            <button type="button" className={styles.danger} onClick={() => act("delete", "DELETE", base)}>
              Delete
            </button>
            <button type="button" className={styles.button} onClick={() => setConfirm(false)}>
              Keep
            </button>
          </span>
        ) : (
          <button type="button" className={styles.textButton} onClick={() => setConfirm(true)}>
            Delete
          </button>
        )}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <h2 className={styles.sectionTitle}>History</h2>
      {events.length === 0 ? (
        <p className={styles.note}>No changes yet.</p>
      ) : (
        <ul className={styles.events}>
          {events.map((event) => (
            <li key={event.id}>
              <EventCard event={event} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
