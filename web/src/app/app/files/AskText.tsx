"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { selectPassages } from "@nythra/shared";
import { openChatWithContext } from "@/lib/chat-context";
import type { ParsedFile } from "@/lib/files/types";
import styles from "./files.module.css";

/** Picks the parts of the file that match a question, shows them, and sends only those to chat. */
export function AskText({ file }: { file: ParsedFile }) {
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [shown, setShown] = useState("");
  const passages = useMemo(() => {
    if (shown.trim().length < 3) return [];
    const sources = file.sections.map((section, index) => ({ id: index, title: section.label, text: section.text }));
    return selectPassages(sources, [shown], 8000, 2).map((passage) => ({ label: file.sections[passage.source]!.label, text: passage.text }));
  }, [file, shown]);
  const total = passages.reduce((sum, passage) => sum + passage.text.length, 0);

  function send() {
    openChatWithContext(
      {
        workspace: "files",
        context: { title: file.name, items: passages.slice(0, 20).map((passage) => ({ label: passage.label, body: passage.text })) },
        prompt: shown,
      },
      router.push,
    );
  }

  return (
    <div className={styles.panelBody}>
      <form
        className={styles.ask}
        onSubmit={(event) => {
          event.preventDefault();
          setShown(question);
        }}
      >
        <label className={styles.label} htmlFor="text-question">
          Your question about the text
        </label>
        <input id="text-question" className={styles.input} value={question} maxLength={500} onChange={(event) => setQuestion(event.target.value)} />
        <button type="submit" className={styles.button} disabled={question.trim().length < 3}>
          Find the relevant parts
        </button>
      </form>
      {shown && !passages.length && <p className={styles.note}>No part of the file matches that question. Try other words.</p>}
      {passages.length > 0 && (
        <div className={styles.passages} data-testid="passages">
          <p className={styles.note}>
            Only these {passages.length} part{passages.length === 1 ? "" : "s"} ({total.toLocaleString("en-US")} characters of {file.sections.reduce((sum, section) => sum + section.text.length, 0).toLocaleString("en-US")}) will be
            sent with your question. Hidden instructions are removed before the AI reads them.
          </p>
          {passages.map((passage, index) => (
            <blockquote key={index} className={styles.passage} data-testid="passage">
              <span className={styles.sectionLabel}>{passage.label}</span>
              {passage.text}
            </blockquote>
          ))}
          <button type="button" className={styles.primaryButton} onClick={send}>
            Send these to Nythra
          </button>
        </div>
      )}
    </div>
  );
}
