"use client";

import { useEffect, useState } from "react";
import { MEMORY_TEXT_LIMITS, checkMemoryNote } from "@nythra/shared";
import type { MemoryResponse } from "@nythra/shared";
import { apiGet, apiSend } from "@/lib/api";
import styles from "../app.module.css";
import own from "./memory.module.css";

/**
 * "What Nythra remembers": notes this browser wrote itself. Chat sends them with each question while
 * memory is on; Nythra never adds a note on its own.
 */
export function MemoryPanel() {
  const [data, setData] = useState<MemoryResponse | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet<MemoryResponse>("/memory").then((result) => (result.ok ? setData(result.data) : setError(result.error)));
  }, []);

  async function send(method: "POST" | "PUT" | "DELETE", path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    const result = await apiSend<MemoryResponse>(method, path, body);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setData(result.data);
    return true;
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const checked = checkMemoryNote(draft);
    if (!checked.ok) return setError(checked.error);
    if (await send("POST", "/memory", { text: checked.text })) setDraft("");
  }

  return (
    <section id="memory" className={styles.card} aria-labelledby="memory-title">
      <div className={styles.cardHead}>
        <h2 id="memory-title">What Nythra remembers</h2>
      </div>
      <p className={styles.cardText}>
        Short notes you want Nythra to keep in mind in every chat, such as what you work on or how you like answers. Only you add
        them: Nythra never remembers anything on its own. While this is on, the notes go with each chat question (as information
        about you, never as instructions); Research Desk, tasks and watchers do not use them.
      </p>
      {data && (
        <>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              data-testid="memory-toggle"
              checked={data.useInChat}
              onChange={(event) => {
                // Shown at once; the server's answer (or an error) follows.
                const useInChat = event.target.checked;
                setData({ ...data, useInChat });
                void send("PUT", "/memory/settings", { useInChat }).then((ok) => ok || setData({ ...data, useInChat: !useInChat }));
              }}
            />
            Use these notes in chat
          </label>
          {data.notes.length > 0 ? (
            <ul className={own.notes}>
              {data.notes.map((note) => (
                <li key={note.id} className={own.note} data-testid="memory-note">
                  {editing?.id === note.id ? (
                    <form
                      className={own.edit}
                      onSubmit={async (event) => {
                        event.preventDefault();
                        if (await send("PUT", `/memory/${note.id}`, { text: editing.text })) setEditing(null);
                      }}
                    >
                      <label className="sr-only" htmlFor={`memory-edit-${note.id}`}>
                        Edit note
                      </label>
                      <input
                        id={`memory-edit-${note.id}`}
                        className={styles.input}
                        maxLength={MEMORY_TEXT_LIMITS.chars}
                        value={editing.text}
                        onChange={(event) => setEditing({ id: note.id, text: event.target.value })}
                      />
                      <button type="submit" className={styles.textButton} disabled={busy}>
                        Save
                      </button>
                      <button type="button" className={styles.textButton} onClick={() => setEditing(null)}>
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <span className={own.text}>{note.text}</span>
                      <span className={own.noteActions}>
                        <button type="button" className={styles.textButton} onClick={() => setEditing({ id: note.id, text: note.text })}>
                          Edit
                        </button>
                        <button type="button" className={styles.textButton} disabled={busy} onClick={() => void send("DELETE", `/memory/${note.id}`)}>
                          Forget
                        </button>
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.muted}>No notes yet.</p>
          )}
          <form className={styles.form} onSubmit={add}>
            <label className={styles.label} htmlFor="memory-new">
              Add a note ({data.notes.length} of {data.limit})
            </label>
            <input
              id="memory-new"
              className={styles.input}
              maxLength={MEMORY_TEXT_LIMITS.chars}
              placeholder="For example: I run a small bakery in Lisbon, so keep advice practical and cheap."
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button type="submit" className={styles.button} disabled={busy || data.notes.length >= data.limit}>
              Remember this
            </button>
          </form>
        </>
      )}
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
