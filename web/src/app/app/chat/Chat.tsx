"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  TaskResponse,
  ChatContext,
  ChatRequest,
  ChatStreamEvent,
  ConversationResponse,
  ConversationSummary,
  ConversationsResponse,
} from "@nythra/shared";
import { CHAT_LIMITS, MEMORY_TEXT_LIMITS, WORKSPACE_INFO, isWorkspaceId } from "@nythra/shared";
import { Markdown } from "@/components/Markdown";
import { apiGet, apiSend } from "@/lib/api";
import { takePendingAttachment, type PendingAttachment } from "@/lib/chat-context";
import { clearRecipe, peekRecipe } from "@/lib/recipe-handoff";
import { streamChat } from "@/lib/chat-stream";
import { refreshStatus, useStatus } from "@/lib/status";
import styles from "./chat.module.css";

type Mode = "normal" | "cheaper" | "low-power";
type Answer = {
  id: string | null;
  content: string;
  status: "streaming" | "complete" | "stopped" | "error";
  modelLabel: string | null;
  mode: Mode | null;
  /** Notes from "What Nythra remembers" sent with the question (live answers only). */
  memories?: number;
};
type Turn = {
  key: string;
  /** Stored user message id (signed in). */
  id: string | null;
  content: string;
  context: ChatContext | null;
  workspace: string | null;
  answers: Answer[];
  shown: number;
};


function newKey() {
  return crypto.randomUUID();
}

function turnsFromMessages(data: ConversationResponse): Turn[] {
  const turns: Turn[] = [];
  for (const message of data.messages) {
    if (message.role === "user") {
      turns.push({
        key: message.id,
        id: message.id,
        content: message.content,
        context: message.context,
        workspace: message.workspace,
        answers: [],
        shown: 0,
      });
    } else {
      const turn = turns.find((item) => item.id === message.replyTo);
      if (!turn) continue;
      turn.answers.push({
        id: message.id,
        content: message.content,
        status: message.status,
        modelLabel: message.modelLabel,
        mode: message.mode,
      });
      turn.shown = turn.answers.length - 1;
    }
  }
  return turns;
}

const MODE_NOTE: Record<Mode, string> = {
  normal: "",
  cheaper: " · smaller model (most of today's budget is used)",
  "low-power": " · low-power mode (free model)",
};

export function Chat() {
  const params = useSearchParams();
  const router = useRouter();
  const status = useStatus();
  const quota = status?.quotas.find((item) => item.kind === "messages");

  // Conversations are kept for this browser; `ready` once the list has loaded.
  const [ready, setReady] = useState(false);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [planning, setPlanning] = useState(false);
  // The attached part a "[Page 14]" citation in an answer points to, shown under that answer.
  const [openCite, setOpenCite] = useState<{ turn: string; label: string } | null>(null);
  // "Remember this" on a message: a note for What Nythra remembers, written by the person (never by Nythra).
  const [remember, setRemember] = useState<{ turn: string; text: string; state: "editing" | "saving" | "saved" | string } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const requestedId = params.get("c");

  const loadList = useCallback(async () => {
    const result = await apiGet<ConversationsResponse>("/conversations");
    if (result.ok) setConversations(result.data.conversations);
  }, []);

  // Who is here, their conversations, and anything a workspace attached.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      setReady(true);
      const recipe = params.get("recipe") ? peekRecipe("chat") : null;
      if (recipe) {
        clearRecipe();
        setInput(recipe.prompt.slice(0, CHAT_LIMITS.messageChars));
        inputRef.current?.focus();
      }
      const pending = params.get("attach") ? takePendingAttachment() : null;
      if (pending && isWorkspaceId(pending.workspace)) {
        setAttachment(pending);
        if (pending.prompt) setInput(pending.prompt);
      }
      await loadList();
    })();
    return () => {
      cancelled = true;
    };
    // Runs once on arrival; later URL changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open the conversation named in the URL.
  useEffect(() => {
    if (!ready || streaming) return;
    if (!requestedId) return;
    if (requestedId === activeId) return;
    let cancelled = false;
    apiGet<ConversationResponse>(`/conversations/${encodeURIComponent(requestedId)}`).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setActiveId(result.data.conversation.id);
      setTurns(turnsFromMessages(result.data));
    });
    return () => {
      cancelled = true;
    };
  }, [ready, requestedId, activeId, streaming]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns]);

  const updateTurn = (key: string, change: (turn: Turn) => Turn) =>
    setTurns((current) => current.map((turn) => (turn.key === key ? change(turn) : turn)));
  const updateLastAnswer = (key: string, change: (answer: Answer) => Answer) =>
    updateTurn(key, (turn) => {
      const answers = [...turn.answers];
      const last = answers.at(-1);
      if (last) answers[answers.length - 1] = change(last);
      return { ...turn, answers };
    });

  async function run(kind: "new" | "regenerate", text = "") {
    if (streaming) return;
    setError(null);
    const pendingAnswer: Answer = { id: null, content: "", status: "streaming", modelLabel: null, mode: null };
    const last = turns.at(-1);
    let key: string;
    let request: ChatRequest;
    const sentAttachment = kind === "new" ? attachment : null;

    if (kind === "new") {
      key = newKey();
      const turn: Turn = {
        key,
        id: null,
        content: text,
        context: sentAttachment?.context ?? null,
        workspace: sentAttachment?.workspace ?? null,
        answers: [pendingAnswer],
        shown: 0,
      };
      request = {
        message: text,
        ...(activeId ? { conversationId: activeId } : {}),
        workspace: sentAttachment?.workspace ?? null,
        context: sentAttachment?.context ?? null,
      };
      setTurns((current) => [...current, turn]);
      setInput("");
      setAttachment(null);
    } else {
      if (!last) return;
      key = last.key;
      if (!last.id) return;
      request = { regenerateOf: last.id };
      updateTurn(key, (turn) => ({ ...turn, answers: [...turn.answers, pendingAnswer], shown: turn.answers.length }));
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    let started = false;

    const onEvent = (event: ChatStreamEvent) => {
      if (event.type === "start") {
        started = true;
        if (event.conversationId && event.conversationId !== activeId) {
          setActiveId(event.conversationId);
          router.replace(`/app/chat?c=${event.conversationId}`, { scroll: false });
        }
        updateTurn(key, (turn) => ({ ...turn, id: event.userMessageId ?? turn.id }));
        updateLastAnswer(key, (answer) => ({
          ...answer,
          id: event.assistantMessageId,
          modelLabel: event.modelLabel,
          mode: event.mode,
          memories: event.memories ?? 0,
        }));
      } else if (event.type === "delta") {
        updateLastAnswer(key, (answer) => ({ ...answer, content: answer.content + event.text }));
      } else if (event.type === "done") {
        updateLastAnswer(key, (answer) => ({
          ...answer,
          status: event.status,
          modelLabel: event.modelLabel,
          mode: event.mode,
        }));
      } else if (event.type === "error") {
        setError(event.message);
      }
    };

    const outcome = await streamChat(request, onEvent, controller.signal);
    abortRef.current = null;
    setStreaming(false);

    if (outcome.kind === "stopped") {
      updateLastAnswer(key, (answer) => (answer.status === "streaming" ? { ...answer, status: "stopped" } : answer));
    } else if (outcome.kind === "refused" || (outcome.kind === "failed" && !started)) {
      // Nothing was answered: undo the attempt and keep what the person wrote.
      if (kind === "new") {
        setTurns((current) => current.filter((turn) => turn.key !== key));
        setInput(text);
        setAttachment(sentAttachment);
      } else {
        updateTurn(key, (turn) => {
          const answers = turn.answers.slice(0, -1);
          return { ...turn, answers, shown: Math.max(0, answers.length - 1) };
        });
      }
      setError(outcome.message);
    } else if (outcome.kind === "failed") {
      updateLastAnswer(key, (answer) => ({ ...answer, status: "error" }));
      setError(outcome.message);
    }
    void refreshStatus();
    void loadList();
    inputRef.current?.focus();
  }

  /** Turns this conversation into a background task; its plan opens on the Tasks page. */
  async function summarizeAsTask() {
    if (streaming || planning) return;
    setPlanning(true);
    setError(null);
    const body = { kind: "summarize-conversation", conversationId: activeId, start: true };
    const result = await apiSend<TaskResponse>("POST", "/tasks", body);
    setPlanning(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push(`/app/tasks?id=${result.data.task.id}`);
  }

  function stop() {
    abortRef.current?.abort();
  }

  function submit(event?: React.FormEvent) {
    event?.preventDefault();
    const text = input.trim();
    if (!text || streaming) return;
    if (text.length > CHAT_LIMITS.messageChars) {
      setError(`Messages can be up to ${CHAT_LIMITS.messageChars} characters.`);
      return;
    }
    void run("new", text);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  async function copyAnswer(answer: Answer, key: string) {
    await navigator.clipboard.writeText(answer.content);
    setCopied(key);
    setTimeout(() => setCopied((current) => (current === key ? null : current)), 1500);
  }

  function newChat() {
    if (streaming) return;
    setActiveId(null);
    setTurns([]);
    setError(null);
    setListOpen(false);
    router.replace("/app/chat", { scroll: false });
    inputRef.current?.focus();
  }

  function openConversation(id: string) {
    if (streaming) return;
    setError(null);
    setListOpen(false);
    router.replace(`/app/chat?c=${id}`, { scroll: false });
  }

  async function rename(event: React.FormEvent) {
    event.preventDefault();
    if (!renaming) return;
    const title = renaming.title.trim();
    const result = await apiSend("PATCH", `/conversations/${renaming.id}`, { title });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setRenaming(null);
    await loadList();
  }

  async function remove(id: string) {
    const result = await apiSend("DELETE", `/conversations/${id}`);
    setConfirmDelete(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (id === activeId) newChat();
    await loadList();
  }

  if (!ready) return <p className={styles.muted}>Loading…</p>;

  const lastTurn = turns.at(-1);
  const remaining = quota?.remaining ?? null;

  return (
    <div className={styles.chat}>
      {(
        <aside className={`${styles.list} ${listOpen ? styles.listOpen : ""}`} aria-label="Conversations">
          <button type="button" className={styles.newChat} onClick={newChat} disabled={streaming}>
            New conversation
          </button>
          {conversations.length === 0 ? (
            <p className={styles.listEmpty}>Your conversations will be listed here.</p>
          ) : (
            <ul className={styles.listItems} data-testid="conversation-list">
              {conversations.map((item) => (
                <li key={item.id} className={item.id === activeId ? styles.listActive : undefined}>
                  {renaming?.id === item.id ? (
                    <form onSubmit={rename} className={styles.renameForm}>
                      <label className="sr-only" htmlFor={`rename-${item.id}`}>
                        New title
                      </label>
                      <input
                        id={`rename-${item.id}`}
                        className={styles.renameInput}
                        value={renaming.title}
                        maxLength={CHAT_LIMITS.titleChars}
                        autoFocus
                        onChange={(event) => setRenaming({ id: item.id, title: event.target.value })}
                        onKeyDown={(event) => event.key === "Escape" && setRenaming(null)}
                      />
                      <button type="submit" className={styles.smallButton}>
                        Save
                      </button>
                    </form>
                  ) : confirmDelete === item.id ? (
                    <div className={styles.confirm} role="group" aria-label={`Delete ${item.title}?`}>
                      <span>Delete this conversation?</span>
                      <button type="button" className={styles.smallDanger} onClick={() => remove(item.id)}>
                        Delete
                      </button>
                      <button type="button" className={styles.smallButton} onClick={() => setConfirmDelete(null)}>
                        Keep
                      </button>
                    </div>
                  ) : (
                    <div className={styles.listRow}>
                      <button
                        type="button"
                        className={styles.listTitle}
                        onClick={() => openConversation(item.id)}
                        aria-current={item.id === activeId ? "page" : undefined}
                      >
                        {item.title}
                      </button>
                      <button
                        type="button"
                        className={styles.iconButton}
                        aria-label={`Rename ${item.title}`}
                        onClick={() => setRenaming({ id: item.id, title: item.title })}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        className={styles.iconButton}
                        aria-label={`Delete ${item.title}`}
                        onClick={() => setConfirmDelete(item.id)}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </aside>
      )}

      <section className={styles.thread} aria-label="Chat">
        <header className={styles.header}>
          <h1 className={styles.title}>{conversations.find((item) => item.id === activeId)?.title ?? "Chat"}</h1>
          <div className={styles.headerSide}>
            {remaining !== null && (
              <span className={styles.quota} data-testid="chat-quota">
                {remaining} {remaining === 1 ? "message" : "messages"} left today
              </span>
            )}
            {turns.some((turn) => turn.answers.some((answer) => answer.content)) && activeId && (
              <button
                type="button"
                className={styles.taskButton}
                onClick={summarizeAsTask}
                disabled={streaming || planning}
                data-testid="summarize-task"
              >
                {planning ? "Planning…" : "Summarize as a task"}
              </button>
            )}
            <button type="button" className={styles.smallButton} onClick={() => setListOpen((open) => !open)} aria-expanded={listOpen}>
              Conversations
            </button>
          </div>
        </header>

        <div className={styles.log} role="log" aria-live="polite" aria-busy={streaming} data-testid="chat-log">
          {turns.length === 0 && (
            <div className={styles.empty}>
              <p>Ask a question, paste something to work through, or describe what you need done.</p>
              <p className={styles.muted}>
                Your conversations are kept in this browser. For research with sources, files, watchers or checks, open a
                workspace from the menu, or ask here and Nythra will point you to it.
              </p>
            </div>
          )}

          {turns.map((turn, index) => {
            const answer = turn.answers[turn.shown];
            const isLast = index === turns.length - 1;
            return (
              <article key={turn.key} className={styles.turn}>
                <div className={styles.userMessage} data-testid="user-message">
                  <p className={styles.userText}>{turn.content}</p>
                  {turn.context && (
                    <details className={styles.attached}>
                      <summary>
                        Attached
                        {turn.workspace && isWorkspaceId(turn.workspace) ? ` from ${WORKSPACE_INFO[turn.workspace].name}` : ""}:{" "}
                        {turn.context.title}
                      </summary>
                      {turn.context.items.map((item) => (
                        <div key={item.label} className={styles.attachedItem}>
                          <strong>{item.label}</strong>
                          <p>{item.body}</p>
                        </div>
                      ))}
                    </details>
                  )}
                </div>
                {remember?.turn === turn.key ? (
                  remember.state === "saved" ? (
                    <p className={styles.rememberNote} role="status" data-testid="remembered">
                      Remembered. Nythra will keep this in mind in every chat.{" "}
                      <a href="/app/account#memory">See what Nythra remembers</a>
                    </p>
                  ) : (
                    <form
                      className={styles.rememberForm}
                      onSubmit={async (event) => {
                        event.preventDefault();
                        setRemember({ ...remember, state: "saving" });
                        const result = await apiSend("POST", "/memory", { text: remember.text });
                        setRemember({ ...remember, state: result.ok ? "saved" : result.error });
                      }}
                    >
                      <label className="sr-only" htmlFor={`remember-${turn.key}`}>
                        Note to remember
                      </label>
                      <input
                        id={`remember-${turn.key}`}
                        className={styles.rememberInput}
                        maxLength={MEMORY_TEXT_LIMITS.chars}
                        value={remember.text}
                        onChange={(event) => setRemember({ ...remember, text: event.target.value, state: "editing" })}
                      />
                      <button type="submit" className={styles.smallButton} disabled={remember.state === "saving"}>
                        Save note
                      </button>
                      <button type="button" className={styles.smallButton} onClick={() => setRemember(null)}>
                        Cancel
                      </button>
                      {remember.state !== "editing" && remember.state !== "saving" && (
                        <span className={styles.rememberError} role="alert">
                          {remember.state}
                        </span>
                      )}
                    </form>
                  )
                ) : (
                  <button
                    type="button"
                    className={styles.rememberButton}
                    onClick={() => setRemember({ turn: turn.key, text: turn.content.replace(/\s+/g, " ").trim().slice(0, MEMORY_TEXT_LIMITS.chars), state: "editing" })}
                  >
                    Remember this
                  </button>
                )}

                {answer && (
                  <div className={styles.answer} data-testid="answer" data-status={answer.status}>
                    {answer.content ? (
                      <Markdown
                        text={answer.content}
                        citations={turn.context?.items.map((item) => item.label)}
                        onCite={(label) => setOpenCite({ turn: turn.key, label })}
                      />
                    ) : answer.status === "streaming" ? (
                      <p className={styles.thinking}>Thinking…</p>
                    ) : (
                      <p className={styles.muted}>No answer.</p>
                    )}
                    {openCite?.turn === turn.key &&
                      (() => {
                        const part = turn.context?.items.find((item) => item.label === openCite.label);
                        return part ? (
                          <blockquote className={styles.citeSource} data-testid="cite-source">
                            <span className={styles.citeSourceHead}>
                              <span>
                                <strong>{part.label}</strong>, as it was sent with your question
                              </span>
                              <button type="button" className={styles.smallButton} onClick={() => setOpenCite(null)}>
                                Close
                              </button>
                            </span>
                            <span className={styles.citeSourceText}>{part.body}</span>
                          </blockquote>
                        ) : null;
                      })()}
                    <div className={styles.answerFoot}>
                      <span className={styles.meta} data-testid="answer-meta">
                        {answer.status === "streaming"
                          ? "Writing…"
                          : answer.status === "stopped"
                            ? "Stopped"
                            : answer.status === "error"
                              ? "The answer was cut off"
                              : answer.modelLabel
                                ? `Answered by ${answer.modelLabel}${MODE_NOTE[answer.mode ?? "normal"]}`
                                : ""}
                      </span>
                      {answer.memories ? (
                        <a className={styles.memoriesUsed} href="/app/account#memory" data-testid="answer-memories">
                          Used {answer.memories} {answer.memories === 1 ? "note" : "notes"} from What Nythra remembers
                        </a>
                      ) : null}
                      {turn.answers.length > 1 && (
                        <span className={styles.versions} role="group" aria-label="Answer versions">
                          <button
                            type="button"
                            className={styles.iconButton}
                            aria-label="Previous version"
                            disabled={turn.shown === 0 || streaming}
                            onClick={() => updateTurn(turn.key, (item) => ({ ...item, shown: item.shown - 1 }))}
                          >
                            ‹
                          </button>
                          <span data-testid="version-label">
                            Version {turn.shown + 1} of {turn.answers.length}
                          </span>
                          <button
                            type="button"
                            className={styles.iconButton}
                            aria-label="Next version"
                            disabled={turn.shown === turn.answers.length - 1 || streaming}
                            onClick={() => updateTurn(turn.key, (item) => ({ ...item, shown: item.shown + 1 }))}
                          >
                            ›
                          </button>
                        </span>
                      )}
                      {answer.content && answer.status !== "streaming" && (
                        <button type="button" className={styles.smallButton} onClick={() => copyAnswer(answer, `${turn.key}-${turn.shown}`)}>
                          {copied === `${turn.key}-${turn.shown}` ? "Copied" : "Copy"}
                        </button>
                      )}
                      {isLast && !streaming && (
                        <button type="button" className={styles.smallButton} onClick={() => run("regenerate")}>
                          Regenerate
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
          <div ref={endRef} />
        </div>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <form className={styles.composer} onSubmit={submit}>
          {attachment && (
            <div className={styles.pending} data-testid="pending-attachment">
              <span>
                Attached from {WORKSPACE_INFO[attachment.workspace].name}: {attachment.context.title}
              </span>
              <button type="button" className={styles.smallButton} onClick={() => setAttachment(null)}>
                Remove
              </button>
            </div>
          )}
          <label className="sr-only" htmlFor="chat-input">
            Message
          </label>
          <textarea
            id="chat-input"
            ref={inputRef}
            className={styles.input}
            rows={3}
            placeholder={lastTurn ? "Reply…" : "Message Nythra…"}
            value={input}
            maxLength={CHAT_LIMITS.messageChars}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={onKeyDown}
          />
          <div className={styles.composerFoot}>
            <span className={styles.hint}>Enter to send · Shift+Enter for a new line</span>
            {streaming ? (
              <button type="button" className={styles.stop} onClick={stop}>
                Stop
              </button>
            ) : (
              <button type="submit" className={styles.send} disabled={!input.trim()}>
                Send
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
