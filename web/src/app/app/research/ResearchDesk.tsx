"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { TASK_TEXT_LIMITS } from "@nythra/shared";
import type { MeResponse, TaskResponse } from "@nythra/shared";
import { apiGet, apiSend } from "@/lib/api";
import { TaskView } from "../tasks/Tasks";
import styles from "../tasks/tasks.module.css";

/** Ask a question; Nythra plans the research, and the plan opens for approval. */
export function ResearchDesk({ embedded = false }: { embedded?: boolean } = {}) {
  const router = useRouter();
  const params = useSearchParams();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  // Other workspaces can suggest a question (?q=, e.g. Trade Lab's "Research this company"); nothing runs until a plan is approved.
  const [question, setQuestion] = useState(() => (params.get("q") ?? "").slice(0, TASK_TEXT_LIMITS.questionChars));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Embedded on its feature page, the plan, the progress and the report stay on that page.
  const [taskId, setTaskId] = useState<string | null>(null);

  useEffect(() => {
    apiGet<MeResponse>("/me").then((result) => setSignedIn(result.ok ? Boolean(result.data.user) : false));
  }, []);

  async function plan(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await apiSend<TaskResponse>("POST", "/tasks", { kind: "research", question });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (embedded) setTaskId(result.data.task.id);
    else router.push(`/app/tasks?id=${result.data.task.id}`);
  }

  return (
    <div className={styles.page}>
      {!embedded && (
        <>
          <h1 className={styles.title}>Research Desk</h1>
        <p className={styles.lead}>
          Ask a question. Nythra plans the research, and once you approve, it searches the web, reads the pages, writes a
          report with citations and checks every claim against the text of its sources. Claims it cannot find in a source are
          marked Couldn&apos;t confirm.
        </p>
        </>
      )}
      {signedIn !== null && (
        <form className={styles.plan} onSubmit={plan}>
          <label className={styles.label} htmlFor="research-question">
            Your question
          </label>
          <textarea
            id="research-question"
            className={styles.textarea}
            rows={4}
            maxLength={TASK_TEXT_LIMITS.questionChars}
            placeholder="For example: What changed in the EU AI Act rules for general-purpose models in 2026?"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
          />
          <div className={styles.actions}>
            <button type="submit" className={styles.primaryButton} disabled={busy || question.trim().length < 8}>
              {busy ? "Planning…" : "Plan the research"}
            </button>
          </div>
          <p className={styles.note}>
            Planning uses one small AI call. Nothing is searched or read until you approve the plan. Your site permissions
            (on the This browser page, or on the plan) are followed for every page.
          </p>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
        </form>
      )}
      {taskId && <TaskView key={taskId} id={taskId} embedded />}
    </div>
  );
}
