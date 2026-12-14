import type { OrbParams, Session } from "./analysis";
import { timeMachine } from "./timemachine";
import type { TimeMachineResult } from "./timemachine";

/* Kept apart from timemachine.ts: the worker imports that file, and a worker must not import the code that starts it. */

/** Runs Time Machine in a Web Worker so the page stays responsive. */
export function runTimeMachine(sessions: Session[], params: OrbParams): Promise<TimeMachineResult | { error: string }> {
  if (typeof Worker === "undefined") return Promise.resolve(timeMachine(sessions, params));
  return new Promise((resolve) => {
    const worker = new Worker(new URL("./timemachine.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<TimeMachineResult | { error: string }>) => {
      resolve(event.data);
      worker.terminate();
    };
    worker.onerror = () => {
      worker.terminate();
      resolve(timeMachine(sessions, params));
    };
    worker.postMessage({ sessions, params });
  });
}
