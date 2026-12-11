"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { LIBRARY_KINDS, WORKSPACE_INFO } from "@nythra/shared";
import type { LibraryItemSummary, LibraryResponse, WorkspaceId } from "@nythra/shared";
import { apiGet, apiSend } from "@/lib/api";
import { useSignedIn } from "@/lib/me";
import shield from "../shield/shield.module.css";
import styles from "./library.module.css";

const WORKSPACES: WorkspaceId[] = ["research", "files", "shield", "studio", "visibility"];

export function Library() {
  const signedIn = useSignedIn();
  const [q, setQ] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [data, setData] = useState<LibraryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ q, workspace });
    const result = await apiGet<LibraryResponse>(`/library?${params}`);
    if (result.ok) setData(result.data);
    else setError(result.error);
  }, [q, workspace]);

  useEffect(() => {
    if (!signedIn) return;
    const timer = setTimeout(() => void load(), 200);
    return () => clearTimeout(timer);
  }, [signedIn, load]);

  return (
    <div className={shield.page}>
      <h1 className={shield.title}>Library</h1>
      <p className={shield.lead}>
        Results you saved from Research Desk, File Lab, Shield, Studio and Visibility Check, exactly as Nythra produced them. Share one
        with a link that anyone can open, and turn the link off whenever you like.
      </p>
      {signedIn === false && (
        <p className={shield.panel} data-testid="library-signed-out">
          The Library needs an account.{" "}
          <Link href="/app/login" className={shield.link}>
            Sign in
          </Link>{" "}
          to keep and share results.
        </p>
      )}
      {signedIn && (
        <>
          <div className={styles.filters}>
            <input className={shield.input} type="search" placeholder="Search titles" aria-label="Search titles" value={q} onChange={(event) => setQ(event.target.value)} />
            <select className={shield.select} aria-label="Workspace" value={workspace} onChange={(event) => setWorkspace(event.target.value)}>
              <option value="">All workspaces</option>
              {WORKSPACES.map((id) => (
                <option key={id} value={id}>
                  {WORKSPACE_INFO[id].name}
                </option>
              ))}
            </select>
          </div>
          {error && (
            <p className={shield.error} role="alert">
              {error}
            </p>
          )}
          {data && (
            <>
              <p className={shield.note} data-testid="library-count">
                {data.items.length} {q || workspace ? "matching" : `of ${data.limit}`} saved result{data.items.length === 1 ? "" : "s"}
              </p>
              {data.items.length === 0 && <p className={shield.panel}>Nothing here yet. Use “Save to Library” under a result to keep it.</p>}
              <ul className={styles.list}>
                {data.items.map((item) => (
                  <Item key={item.id} item={item} reload={load} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Item({ item, reload }: { item: LibraryItemSummary; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(run: () => Promise<{ ok: boolean; error?: string }>) {
    setBusy(true);
    setError(null);
    const result = await run();
    setBusy(false);
    if (!result.ok) setError(result.error ?? "Something went wrong.");
    await reload();
  }

  return (
    <li className={styles.item} data-testid="library-item" data-id={item.id} data-kind={item.kind}>
      <div className={styles.head}>
        <div>
          <h2 className={styles.itemTitle}>{item.title}</h2>
          <p className={shield.note}>
            {LIBRARY_KINDS[item.kind].label} · {item.origin === "server" ? "made by Nythra's server" : "computed in your browser"} · saved{" "}
            {new Date(item.createdAt).toLocaleString("en")} · {Math.max(1, Math.round(item.bytes / 1024))} KB
            {item.shared && (
              <span data-testid="library-shared">
                {" "}
                · shared since {new Date(item.shared.since).toLocaleDateString("en")}, opened {item.shared.views} time{item.shared.views === 1 ? "" : "s"}
              </span>
            )}
          </p>
        </div>
      </div>
      <div className={shield.actions}>
        <button type="button" className={shield.button} onClick={() => setOpen(!open)}>
          {open ? "Hide" : "Open"}
        </button>
        <button
          type="button"
          className={shield.button}
          disabled={busy}
          onClick={() =>
            act(async () => {
              const result = await apiSend<{ url: string }>("POST", `/library/${item.id}/share`, {});
              if (result.ok) setUrl(result.data.url);
              return result;
            })
          }
        >
          {item.shared ? "New share link" : "Share"}
        </button>
        {item.shared && (
          <button
            type="button"
            className={shield.button}
            disabled={busy}
            onClick={() =>
              act(async () => {
                setUrl(null);
                return apiSend("DELETE", `/library/${item.id}/share`, {});
              })
            }
          >
            Turn off link
          </button>
        )}
        {confirm ? (
          <button type="button" className={shield.danger} disabled={busy} onClick={() => act(() => apiSend("DELETE", `/library/${item.id}`, {}))}>
            Yes, delete it
          </button>
        ) : (
          <button type="button" className={shield.textButton} onClick={() => setConfirm(true)}>
            Delete
          </button>
        )}
      </div>
      {url && (
        <div className={styles.share}>
          <input className={shield.input} readOnly value={url} aria-label="Share link" data-testid="share-url" onFocus={(event) => event.target.select()} />
          <p className={shield.note}>Copy the link now: it is shown only once. A new link replaces the old one.</p>
        </div>
      )}
      {error && (
        <p className={shield.error} role="alert">
          {error}
        </p>
      )}
      {open && <iframe className={styles.preview} title={`Preview of ${item.title}`} src={`/api/library/${item.id}/view`} data-testid="library-preview" />}
    </li>
  );
}
