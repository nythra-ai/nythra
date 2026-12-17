"use client";

import { useState } from "react";
import styles from "./token.module.css";

/** Copies the official address exactly; says so if the browser refuses. */
export function CopyAddress({ address }: { address: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2500);
  };
  return (
    <button type="button" className={styles.copy} onClick={copy} data-testid="copy-address">
      {state === "copied" ? "Copied" : state === "failed" ? "Select the address to copy" : "Copy address"}
    </button>
  );
}
