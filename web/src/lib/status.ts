"use client";

import { useSyncExternalStore } from "react";
import type { StatusResponse } from "@nythra/shared";
import { apiGet } from "./api";
import { onAuthChanged } from "./auth-events";

/** One shared copy of /api/status for every component that shows it. */
let current: StatusResponse | null = null;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let stopAuth: (() => void) | null = null;

export async function refreshStatus() {
  const result = await apiGet<StatusResponse>("/status");
  if (result.ok) {
    current = result.data;
    for (const listener of listeners) listener();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    void refreshStatus();
    timer = setInterval(() => void refreshStatus(), 60_000);
    stopAuth = onAuthChanged(() => void refreshStatus());
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (timer) clearInterval(timer);
      stopAuth?.();
      timer = null;
      stopAuth = null;
    }
  };
}

export function useStatus(): StatusResponse | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}
