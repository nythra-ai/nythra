const EVENT = "nythra:auth-changed";

/** Tells listeners (the sidebar account link) that sign-in state changed. */
export function notifyAuthChanged() {
  window.dispatchEvent(new Event(EVENT));
}

export function onAuthChanged(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
