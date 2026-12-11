"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { InboxResponse } from "@nythra/shared";
import { apiGet, apiSend } from "@/lib/api";
import styles from "../watchers/watchers.module.css";
import { EventCard } from "./EventCard";

export function Inbox() {
  const [data, setData] = useState<InboxResponse | null>(null);
  const [error, setError] = useState<{ status: number; text: string } | null>(null);
  const load = useCallback(async () => {
    const result = await apiGet<InboxResponse>("/inbox");
    if (result.ok) setData(result.data);
    else setError({ status: result.status, text: result.error });
  }, []);
  useEffect(() => {
    let cancelled = false;
    apiGet<InboxResponse>("/inbox").then((result) => {
      if (cancelled) return;
      if (result.ok) setData(result.data);
      else setError({ status: result.status, text: result.error });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function read(ids?: string[]) {
    await apiSend("POST", "/inbox/read", ids ? { ids } : {});
    await load();
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Inbox</h1>
      <p className={styles.lead}>
        What your <Link href="/app/watchers" className={styles.link}>watchers</Link> found, newest first. Each summary covers only the change that
        was detected; the lines themselves are underneath.
      </p>
      {error && (
        <p className={styles.panel}>
          {error.status === 401 ? (
            <>
              <Link href="/app/login" className={styles.link}>
                Sign in
              </Link>{" "}
              to see your inbox.
            </>
          ) : (
            error.text
          )}
        </p>
      )}
      {data && (
        <>
          <div className={styles.actions}>
            <span className={styles.note} data-testid="inbox-unread">
              {data.unread} unread
            </span>
            {data.unread > 0 && (
              <button type="button" className={styles.button} onClick={() => read()}>
                Mark all as read
              </button>
            )}
          </div>
          {data.events.length === 0 ? (
            <p className={styles.note}>Nothing yet. Changes appear here when a watcher finds one.</p>
          ) : (
            <ul className={styles.events}>
              {data.events.map((event) => (
                <li key={event.id}>
                  <EventCard event={event} onRead={() => read([event.id])} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
