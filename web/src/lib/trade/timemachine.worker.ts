/// <reference lib="webworker" />
import type { OrbParams, Session } from "./analysis";
import { timeMachine } from "./timemachine";

/** Time Machine off the main thread: 10,000 simulated days take a moment. */
self.onmessage = (event: MessageEvent<{ sessions: Session[]; params: OrbParams }>) => {
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(timeMachine(event.data.sessions, event.data.params));
};
