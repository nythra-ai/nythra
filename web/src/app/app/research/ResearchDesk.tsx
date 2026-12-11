"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { TASK_TEXT_LIMITS } from "@nythra/shared";
import type { MeResponse, TaskResponse } from "@nythra/shared";
import { apiGet, apiSend } from "@/lib/api";
import styles from "../tasks/tasks.module.css";

/** Ask a question; Nythra plans the research, and the plan opens for approval. */
export function ResearchDesk() {
  const router = useRouter();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    router.push(`/app/tasks?id=${result.data.task.id}`);
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Research Desk</h1>
      <p className={styles.lead}>
        Ask a question. Nythra plans the research, and once you approve, it searches the web, reads the pages, writes a
        report with citations and checks every claim against the text of its sources. Claims it cannot find in a source are
        marked Couldn&apos;t confirm.
      </p>
      {signedIn === false && (
        <p className={styles.plan} data-testid="research-sign-in">
          Research needs an account, so your reports are kept and your daily allowance is your own.{" "}
          <Link href="/app/login" className={styles.inlineLink}>
            Sign in
          </Link>{" "}
          to start.
        </p>
      )}
      {signedIn && (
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
            (in your account settings, or on the plan) are followed for every page.
          </p>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
