/// <reference lib="webworker" />
import { parseNonPdf } from "./parse";

/** Parses files off the main thread so the page stays responsive. The file never leaves the browser. */
self.onmessage = (event: MessageEvent<{ id: number; name: string; bytes: ArrayBuffer }>) => {
  const { id, name, bytes } = event.data;
  const result = parseNonPdf(name, new Uint8Array(bytes));
  (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, result });
};
