"use client";

import Link from "next/link";
import { useState } from "react";
import type { SaveToLibraryRequest } from "@nythra/shared";
import { apiSend } from "@/lib/api";
import { useSignedIn } from "@/lib/me";
import styles from "./SaveToLibrary.module.css";

/**
 * "Save to Library" and "Share" for a result. Saving keeps the result exactly as Nythra produced it;
 * sharing makes an unguessable public link (shown once) that can be turned off in the Library.
 */
export function SaveToLibrary({ request }: { request: () => SaveToLibraryRequest }) {
  const signedIn = useSignedIn();
  const [saved, setSaved] = useState<{ id: string } | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (signedIn === false)
    return (
      <p className={styles.note} data-testid="library-sign-in">
        <Link href="/app/login" className={styles.link}>
          Sign in
        </Link>{" "}
        to save this to your Library or share it.
      </p>
    );

  async function save(): Promise<string | null> {
    if (saved) return saved.id;
    const result = await apiSend<{ id: string }>("POST", "/library", request());
    if (!result.ok) {
      setError(result.error);
      return null;
    }
    setSaved({ id: result.data.id });
    return result.data.id;
  }

  async function onSave() {
    setBusy(true);
    setError(null);
    await save();
    setBusy(false);
  }

  async function onShare() {
    setBusy(true);
    setError(null);
    const id = await save();
    if (id) {
      const result = await apiSend<{ url: string }>("POST", `/library/${id}/share`, {});
      if (result.ok) setUrl(result.data.url);
      else setError(result.error);
    }
    setBusy(false);
  }

  return (
    <div className={styles.box} data-testid="save-to-library">
      <div className={styles.row}>
        <button type="button" className={styles.button} disabled={busy || saved !== null || signedIn !== true} onClick={onSave}>
          {saved ? "Saved to Library" : "Save to Library"}
        </button>
        <button type="button" className={styles.button} disabled={busy || url !== null || signedIn !== true} onClick={onShare}>
          {url ? "Link created" : "Share"}
        </button>
        {saved && (
          <Link href="/app/library" className={styles.link}>
            Open Library
          </Link>
        )}
      </div>
      {url && (
        <div className={styles.share}>
          <input className={styles.url} readOnly value={url} aria-label="Share link" data-testid="share-url" onFocus={(event) => event.target.select()} />
          <button
            type="button"
            className={styles.button}
            onClick={async () => {
              await navigator.clipboard.writeText(url).catch(() => undefined);
              setCopied(true);
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
          <p className={styles.note}>Anyone with this link can see the result. Copy it now: it is shown only once. You can turn it off in the Library at any time.</p>
        </div>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
