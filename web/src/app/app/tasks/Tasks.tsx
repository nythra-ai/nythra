"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { TASK_STATUS_LABELS } from "@nythra/shared";
import type {
  TaskDetail,
  TaskPermissions,
  TaskResource,
  TaskResponse,
  TaskStatus,
  TaskStep,
  TaskSummary,
  TasksResponse,
} from "@nythra/shared";
import { Markdown } from "@/components/Markdown";
import { apiGet, apiSend } from "@/lib/api";
import { refreshStatus } from "@/lib/status";
import {
  duration,
  isActive,
  notificationsOn,
  notificationsSupported,
  sitesFromText,
  turnOffNotifications,
  turnOnNotifications,
  usd,
} from "@/lib/tasks";
import { ResearchReportView } from "./ResearchReport";
import styles from "./tasks.module.css";

export function Tasks() {
  const params = useSearchParams();
  const id = params.get("id");
  return id ? <TaskView key={id} id={id} /> : <TaskBoard />;
}

/* ---------- board ---------- */

const COLUMNS: { title: string; statuses: TaskStatus[] }[] = [
  { title: "Needs approval", statuses: ["proposed"] },
  { title: "Waiting", statuses: ["waiting"] },
  { title: "Running", statuses: ["running"] },
  { title: "Done", statuses: ["done"] },
  { title: "Failed or cancelled", statuses: ["failed", "cancelled"] },
];

function TaskBoard() {
  const [tasks, setTasks] = useState<TaskSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const load = async () => {
      const result = await apiGet<TasksResponse>("/tasks");
      if (cancelled) return;
      if (result.ok) {
        setTasks(result.data.tasks);
        setError(null);
      } else setError(result.error);
      const busy = result.ok && result.data.tasks.some((task) => isActive(task.status));
      timer = setTimeout(load, busy ? 2000 : 15000);
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Tasks</h1>
          <p className={styles.lead}>
            Bigger jobs run in the background, one step at a time, after you approve their plan. Today Nythra can
            summarize a conversation as a task: open it in <Link href="/app/chat">Chat</Link> and choose{" "}
            <strong>Summarize as a task</strong>.
          </p>
        </div>
        <NotifyToggle />
      </header>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {tasks === null && !error && <p className={styles.muted}>Loading…</p>}
      {tasks && tasks.length === 0 && <p className={styles.muted}>No tasks yet.</p>}
      {tasks && tasks.length > 0 && (
        <div className={styles.board} data-testid="task-board">
          {COLUMNS.map((column) => {
            const items = tasks.filter((task) => column.statuses.includes(task.status));
            return (
              <section key={column.title} className={styles.column} aria-label={column.title}>
                <h2 className={styles.columnTitle}>
                  {column.title} <span className={styles.count}>{items.length}</span>
                </h2>
                {items.map((task) => (
                  <Link key={task.id} href={`/app/tasks?id=${task.id}`} className={styles.taskCard} data-testid="task-card">
                    <span className={styles.taskTitle}>{task.title}</span>
                    <span className={styles.taskMeta}>
                      <StatusBadge status={task.status} /> {task.stepsDone} of {task.stepsTotal} steps
                    </span>
                    <span className={styles.progress} aria-hidden="true">
                      <span style={{ width: `${task.stepsTotal ? (task.stepsDone / task.stepsTotal) * 100 : 0}%` }} />
                    </span>
                  </Link>
                ))}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: TaskStatus }) {
  return (
    <span className={`${styles.status} ${styles[`status_${status}`] ?? ""}`} data-testid="task-status">
      {TASK_STATUS_LABELS[status]}
    </span>
  );
}

function NotifyToggle() {
  const [on, setOn] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => setOn(notificationsSupported() ? notificationsOn() : null);
    sync();
    window.addEventListener("nythra:task-notify", sync);
    return () => window.removeEventListener("nythra:task-notify", sync);
  }, []);
  if (on === null) return null;
  return (
    <div className={styles.notify}>
      <button
        type="button"
        className={styles.smallButton}
        onClick={async () => {
          if (on) {
            turnOffNotifications();
            setNote(null);
            return;
          }
          const granted = await turnOnNotifications();
          setNote(granted ? null : "Your browser blocked notifications for Nythra. You can allow them in the site settings.");
        }}
      >
        {on ? "Browser notifications on" : "Notify me in this browser"}
      </button>
      {note && <p className={styles.note}>{note}</p>}
    </div>
  );
}

/* ---------- one task ---------- */

export function TaskView({ id, embedded = false }: { id: string; embedded?: boolean }) {
  const router = useRouter();
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    const result = await apiGet<TaskResponse>(`/tasks/${encodeURIComponent(id)}`);
    if (result.ok) setTask(result.data.task);
    else if (result.status === 404) setMissing(true);
    else setError(result.error);
    return result.ok ? result.data.task : null;
  }, [id]);

  // Follow the task while it runs.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const tick = async () => {
      const current = await load();
      if (cancelled) return;
      if (current && isActive(current.status)) timer = setTimeout(tick, 1200);
    };
    void tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [load]);

  async function act(name: string, method: "POST" | "PATCH" | "DELETE", path: string, body: unknown = {}) {
    setBusy(name);
    setError(null);
    const result = await apiSend<TaskResponse>(method, path, body);
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    if (method === "DELETE") {
      if (embedded) setMissing(true);
      else router.push("/app/tasks");
      return true;
    }
    setTask(result.data.task);
    void refreshStatus();
    // Watch the run that just started.
    if (isActive(result.data.task.status)) {
      const follow = async () => {
        const current = await load();
        if (current && isActive(current.status)) setTimeout(follow, 1200);
      };
      setTimeout(follow, 800);
    }
    return true;
  }

  if (missing) {
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>Task not found</h1>
        <p className={styles.lead}>
          It may have been deleted. <Link href="/app/tasks">Back to Tasks</Link>
        </p>
      </div>
    );
  }
  if (!task) return <p className={styles.muted}>{error ?? "Loading…"}</p>;

  const base = `/tasks/${encodeURIComponent(task.id)}`;
  return (
    <div className={styles.page} data-testid="task-view" data-status={task.status}>
      {!embedded && (
        <p className={styles.back}>
          <Link href="/app/tasks">← All tasks</Link>
        </p>
      )}
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{task.title}</h1>
          <p className={styles.taskMeta}>
            <StatusBadge status={task.status} /> {task.stepsDone} of {task.stepsTotal} steps
            {task.costUsd > 0 && (
              <>
                {" "}
                · {isActive(task.status) ? "cost so far" : "cost"} {usd(task.costUsd)}
              </>
            )}
          </p>
        </div>
        <NotifyToggle />
      </header>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {task.status === "proposed" &&
        (editing ? (
          <PlanEditor
            task={task}
            busy={busy === "save"}
            onCancel={() => setEditing(false)}
            onSave={async (body) => {
              if (await act("save", "PATCH", base, body)) setEditing(false);
            }}
          />
        ) : (
          <PlanCard task={task}>
            <div className={styles.actions}>
              <button type="button" className={styles.primaryButton} disabled={busy !== null} onClick={() => act("approve", "POST", `${base}/approve`)}>
                {busy === "approve" ? "Starting…" : "Approve"}
              </button>
              <button type="button" className={styles.button} disabled={busy !== null} onClick={() => setEditing(true)}>
                Edit
              </button>
              <button type="button" className={styles.button} disabled={busy !== null} onClick={() => act("cancel", "POST", `${base}/cancel`)}>
                Cancel
              </button>
            </div>
            <p className={styles.note}>
              Nothing runs until you approve. Approving uses 1 of today&apos;s {task.kind === "research" ? "research runs" : "tasks"}.
            </p>
          </PlanCard>
        ))}

      {task.status !== "proposed" && (
        <>
          {task.status === "failed" && (
            <section className={styles.problem} data-testid="task-error">
              <p>{task.error ?? "The task stopped."}</p>
              <p className={styles.note}>Resume starts again from the step that stopped. Finished steps are kept and not paid for again.</p>
              <PermissionsForm
                permissions={task.permissions}
                busy={busy === "permissions"}
                submitLabel="Save permissions"
                onSubmit={(permissions) => act("permissions", "PATCH", base, { permissions })}
              />
              <div className={styles.actions}>
                <button type="button" className={styles.primaryButton} disabled={busy !== null} onClick={() => act("resume", "POST", `${base}/resume`)}>
                  {busy === "resume" ? "Resuming…" : "Resume"}
                </button>
              </div>
            </section>
          )}
          {task.status === "cancelled" && <p className={styles.note}>This task was cancelled. Steps that had finished are kept below.</p>}

          {task.status === "done" && task.report && <ResearchReportView report={task.report} taskId={task.id} />}

          {task.status === "done" && task.result && !task.report && (
            <section className={styles.result} aria-label="Result" data-testid="task-result">
              <h2 className={styles.sectionTitle}>Result</h2>
              <Markdown text={task.result} />
            </section>
          )}

          <Progress steps={task.steps} />

          {isActive(task.status) && (
            <div className={styles.actions}>
              <button type="button" className={styles.button} disabled={busy !== null} onClick={() => act("cancel", "POST", `${base}/cancel`)}>
                {busy === "cancel" ? "Cancelling…" : "Cancel task"}
              </button>
            </div>
          )}


          <Trail task={task} />

          {!isActive(task.status) && (
            <div className={styles.actions}>
              <button type="button" className={styles.textButton} disabled={busy !== null} onClick={() => act("delete", "DELETE", base)}>
                Delete this task
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function PlanCard({ task, children }: { task: TaskDetail; children: React.ReactNode }) {
  return (
    <section className={styles.plan} aria-label="The Plan" data-testid="plan-card">
      <h2 className={styles.sectionTitle}>The Plan</h2>
      <ol className={styles.planSteps}>
        {task.steps.map((step) => (
          <li key={step.index} data-testid="plan-step">
            <span className={styles.stepTitle}>{step.title}</span>
            <span className={styles.stepDetail}>{step.detail}</span>
            <span className={styles.stepTags}>
              {step.usesAi ? "Uses AI" : "No AI"}
              {step.optional ? " · optional" : ""}
            </span>
          </li>
        ))}
      </ol>
      <dl className={styles.facts}>
        <div>
          <dt>Uses</dt>
          <dd data-testid="plan-sources">
            {task.sources.map(describeSource).join(", ")}
          </dd>
        </div>
        <div>
          <dt>Estimated cost</dt>
          <dd data-testid="plan-estimate">
            about {usd(task.estimate.costUsd)}, at most {usd(task.estimate.maxCostUsd)} ({task.estimate.aiCalls} AI{" "}
            {task.estimate.aiCalls === 1 ? "call" : "calls"}), paid by Nythra
            {task.estimate.searches !== undefined && (
              <>
                <br />
                up to {task.estimate.searches} web {task.estimate.searches === 1 ? "search" : "searches"} and {task.estimate.pages} pages read
              </>
            )}
            {task.estimate.planCostUsd ? (
              <>
                <br />
                making this plan cost {usd(task.estimate.planCostUsd)}
              </>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>Quota</dt>
          <dd>{task.kind === "research" ? "1 research run" : "1 task"}</dd>
        </div>
        <div>
          <dt>Permissions</dt>
          <dd data-testid="plan-permissions">{describePermissions(task.permissions)}</dd>
        </div>
      </dl>
      {children}
    </section>
  );
}

function describePermissions(permissions: TaskPermissions): string {
  const parts: string[] = [];
  if (permissions.onlyMyFiles) parts.push("only your own material, no websites");
  if (permissions.allowedSites.length) parts.push(`only these sites: ${permissions.allowedSites.join(", ")}`);
  if (permissions.blockedSites.length) parts.push(`never these sites: ${permissions.blockedSites.join(", ")}`);
  return parts.length ? parts.join("; ") : "any public website the plan names";
}

function PlanEditor({
  task,
  busy,
  onCancel,
  onSave,
}: {
  task: TaskDetail;
  busy: boolean;
  onCancel: () => void;
  onSave: (body: { keep: number[]; instructions: Record<string, string>; permissions: TaskPermissions }) => void;
}) {
  const [keep, setKeep] = useState(() => task.steps.map((step) => step.index));
  const [instructions, setInstructions] = useState<Record<string, string>>(() =>
    Object.fromEntries(task.steps.filter((step) => step.usesAi).map((step) => [String(step.index), step.instruction ?? ""])),
  );
  const [allowed, setAllowed] = useState(task.permissions.allowedSites.join(", "));
  const [blocked, setBlocked] = useState(task.permissions.blockedSites.join(", "));
  const [onlyMine, setOnlyMine] = useState(task.permissions.onlyMyFiles);

  return (
    <form
      className={styles.plan}
      aria-label="Edit the plan"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({
          keep,
          instructions,
          permissions: { allowedSites: sitesFromText(allowed), blockedSites: sitesFromText(blocked), onlyMyFiles: onlyMine },
        });
      }}
    >
      <h2 className={styles.sectionTitle}>Edit the plan</h2>
      <ol className={styles.planSteps}>
        {task.steps.map((step) => (
          <li key={step.index}>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={keep.includes(step.index)}
                disabled={!step.optional}
                onChange={(event) =>
                  setKeep((current) =>
                    event.target.checked ? [...current, step.index].sort((a, b) => a - b) : current.filter((index) => index !== step.index),
                  )
                }
              />
              <span className={styles.stepTitle}>{step.title}</span>
            </label>
            {!step.optional && <span className={styles.stepTags}>Needed</span>}
            {step.usesAi && (
              <>
                <label className={styles.label} htmlFor={`instruction-${step.index}`}>
                  Instruction for “{step.title}”
                </label>
                <textarea
                  id={`instruction-${step.index}`}
                  className={styles.textarea}
                  rows={3}
                  maxLength={600}
                  value={instructions[String(step.index)] ?? ""}
                  onChange={(event) => setInstructions((current) => ({ ...current, [String(step.index)]: event.target.value }))}
                />
              </>
            )}
          </li>
        ))}
      </ol>
      <PermissionFields allowed={allowed} blocked={blocked} onlyMine={onlyMine} setAllowed={setAllowed} setBlocked={setBlocked} setOnlyMine={setOnlyMine} />
      <div className={styles.actions}>
        <button type="submit" className={styles.primaryButton} disabled={busy}>
          {busy ? "Saving…" : "Save changes"}
        </button>
        <button type="button" className={styles.button} onClick={onCancel}>
          Discard changes
        </button>
      </div>
    </form>
  );
}

function PermissionFields(props: {
  allowed: string;
  blocked: string;
  onlyMine: boolean;
  setAllowed: (value: string) => void;
  setBlocked: (value: string) => void;
  setOnlyMine: (value: boolean) => void;
}) {
  return (
    <fieldset className={styles.permissions}>
      <legend className={styles.label}>Permissions</legend>
      <label className={styles.check}>
        <input type="checkbox" checked={props.onlyMine} onChange={(event) => props.setOnlyMine(event.target.checked)} />
        Only my own material (no websites)
      </label>
      <label className={styles.label} htmlFor="allowed-sites">
        Only these sites (empty: any site)
      </label>
      <input id="allowed-sites" className={styles.inputField} value={props.allowed} placeholder="example.com, docs.example.org" onChange={(event) => props.setAllowed(event.target.value)} />
      <label className={styles.label} htmlFor="blocked-sites">
        Never these sites
      </label>
      <input id="blocked-sites" className={styles.inputField} value={props.blocked} placeholder="example.net" onChange={(event) => props.setBlocked(event.target.value)} />
    </fieldset>
  );
}

function PermissionsForm({
  permissions,
  busy,
  submitLabel,
  onSubmit,
}: {
  permissions: TaskPermissions;
  busy: boolean;
  submitLabel: string;
  onSubmit: (permissions: TaskPermissions) => void;
}) {
  const [allowed, setAllowed] = useState(permissions.allowedSites.join(", "));
  const [blocked, setBlocked] = useState(permissions.blockedSites.join(", "));
  const [onlyMine, setOnlyMine] = useState(permissions.onlyMyFiles);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({ allowedSites: sitesFromText(allowed), blockedSites: sitesFromText(blocked), onlyMyFiles: onlyMine });
      }}
    >
      <PermissionFields allowed={allowed} blocked={blocked} onlyMine={onlyMine} setAllowed={setAllowed} setBlocked={setBlocked} setOnlyMine={setOnlyMine} />
      <button type="submit" className={styles.button} disabled={busy}>
        {busy ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}

const STEP_LABEL: Record<TaskStep["status"], string> = {
  pending: "Waiting",
  running: "Running",
  done: "Done",
  failed: "Failed",
  blocked: "Blocked",
  cancelled: "Cancelled",
};

function Progress({ steps }: { steps: TaskStep[] }) {
  return (
    <ol className={styles.progressList} aria-label="Steps" data-testid="task-steps">
      {steps.map((step) => (
        <li key={step.index} className={styles.progressItem} data-testid="task-step" data-status={step.status}>
          <span className={`${styles.dot} ${styles[`dot_${step.status}`] ?? ""}`} aria-hidden="true" />
          <div>
            <span className={styles.stepTitle}>{step.title}</span>
            <span className={styles.stepState}>{STEP_LABEL[step.status]}</span>
            {step.summary && step.status === "done" && <span className={styles.stepDetail}>{step.summary}</span>}
            {step.error && <span className={styles.stepError}>{step.error}</span>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** "How I got this": what each step read, which model, how long, what it cost. */
function Trail({ task }: { task: TaskDetail }) {
  const ran = task.steps.filter((step) => step.startedAt);
  if (ran.length === 0) return null;
  return (
    <details className={styles.trail} open={task.status === "done"} data-testid="task-trail">
      <summary>How I got this</summary>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Step</th>
              <th scope="col">Read</th>
              <th scope="col">Model</th>
              <th scope="col">Time</th>
              <th scope="col">Cost</th>
            </tr>
          </thead>
          <tbody>
            {ran.map((step) => (
              <tr key={step.index} data-testid="trail-row">
                <td>
                  {step.title}
                  {step.attempts > 1 ? ` (${step.attempts} tries)` : ""}
                </td>
                <td>{step.resources.length ? step.resources.map(describeSource).join(", ") : "earlier steps"}</td>
                <td>{step.modelLabel ?? "No AI"}</td>
                <td className={styles.nowrap}>{duration(step.startedAt, step.finishedAt)}</td>
                <td className={styles.nowrap} data-testid="trail-cost">
                  {usd(step.costUsd)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4}>
                Total cost
                {task.estimate.planCostUsd ? ` (plus ${usd(task.estimate.planCostUsd)} for making the plan)` : ""}
              </td>
              <td className={styles.nowrap} data-testid="trail-total">
                {usd(task.costUsd)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <WorkLog steps={task.steps} />
    </details>
  );
}

const describeSource = (source: TaskResource) =>
  source.kind === "conversation" ? `your conversation “${source.title}”` : source.kind === "web" ? `web search “${source.query}”` : source.url;

/** Searches, pages read, pages turned down (and why), and what the shield removed. */
function WorkLog({ steps }: { steps: TaskStep[] }) {
  const entries = steps.flatMap((step) => step.trail.map((entry) => ({ step: step.index, entry })));
  if (!entries.length) return null;
  return (
    <ul className={styles.workLog} data-testid="work-log">
      {entries.map(({ step, entry }, index) => (
        <li key={index} data-kind={entry.kind} data-testid="work-log-entry">
          <span className={styles.logStep}>Step {step + 1}</span>
          {entry.kind === "search" && (
            <span>
              Searched “{entry.query}”: {entry.results} results{entry.cached ? " (from the 24-hour cache)" : ""}
            </span>
          )}
          {entry.kind === "read" && (
            <span>
              Read <a href={entry.url} target="_blank" rel="noopener noreferrer nofollow">{entry.title ?? entry.url}</a> ({entry.chars.toLocaleString("en-US")} characters)
            </span>
          )}
          {entry.kind === "rejected" && (
            <span>
              Not read: {entry.url}. {entry.reason}
            </span>
          )}
          {entry.kind === "flagged" && (
            <span className={styles.flagged}>
              {entry.finding} on {entry.url}: “{entry.excerpt}”
            </span>
          )}
          {entry.kind === "note" && <span>{entry.text}</span>}
        </li>
      ))}
    </ul>
  );
}
