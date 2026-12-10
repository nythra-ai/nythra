"use client";

import { useEffect, useRef } from "react";

type TurnstileApi = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile missing")));
    script.onerror = () => {
      loading = null;
      reject(new Error("Turnstile failed to load"));
    };
    document.head.append(script);
  });
  return loading;
}

type Props = {
  siteKey: string;
  /** Called with a fresh token, or null when it expires or the check fails. */
  onToken: (token: string | null) => void;
  /** Called when the widget cannot load at all. */
  onUnavailable: () => void;
  /** Change it to get a brand-new widget (tokens are single use). */
  resetKey: number;
  className?: string;
};

/** Cloudflare Turnstile, rendered explicitly so it can be reset after each use. */
export function Turnstile({ siteKey, onToken, onUnavailable, resetKey, className }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onToken, onUnavailable });

  useEffect(() => {
    handlers.current = { onToken, onUnavailable };
  }, [onToken, onUnavailable]);

  useEffect(() => {
    let widgetId: string | null = null;
    let cancelled = false;
    loadTurnstile()
      .then((api) => {
        if (cancelled || !container.current) return;
        widgetId = api.render(container.current, {
          sitekey: siteKey,
          theme: "dark",
          action: "email-sign-in",
          callback: (token: string) => handlers.current.onToken(token),
          "expired-callback": () => handlers.current.onToken(null),
          "error-callback": () => handlers.current.onToken(null),
        });
      })
      .catch(() => {
        if (!cancelled) handlers.current.onUnavailable();
      });
    return () => {
      cancelled = true;
      if (widgetId) window.turnstile?.remove(widgetId);
    };
  }, [siteKey, resetKey]);

  return <div ref={container} className={className} data-testid="turnstile" />;
}
