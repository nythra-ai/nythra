import type { ApiError, ChatRequest, ChatStreamEvent } from "@nythra/shared";

export type StreamOutcome =
  | { kind: "finished" }
  | { kind: "stopped" }
  | { kind: "refused"; status: number; message: string }
  | { kind: "failed"; message: string };

/**
 * POSTs a chat request and feeds each server-sent event to `onEvent` as it arrives.
 * Aborting `signal` (the Stop button) closes the connection, which cancels the model call on the server.
 */
export async function streamChat(
  request: ChatRequest,
  onEvent: (event: ChatStreamEvent) => void,
  signal: AbortSignal,
): Promise<StreamOutcome> {
  let response: Response;
  try {
    response = await fetch("/api/chat", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(request),
      signal,
    });
  } catch {
    if (signal.aborted) return { kind: "stopped" };
    return { kind: "failed", message: "Nythra could not be reached. Check your connection and try again." };
  }

  if (!response.ok || !response.body) {
    let message = `Something went wrong (${response.status}).`;
    try {
      message = ((await response.json()) as ApiError).error ?? message;
    } catch {
      // keep the status message
    }
    return { kind: "refused", status: response.status, message };
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let boundary: number;
      while ((boundary = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        for (const line of block.split("\n")) {
          if (!line.startsWith("data:")) continue;
          try {
            onEvent(JSON.parse(line.slice(5).trim()) as ChatStreamEvent);
          } catch {
            // ignore a malformed line
          }
        }
      }
    }
  } catch {
    if (signal.aborted) return { kind: "stopped" };
    return { kind: "failed", message: "The answer was cut off. Try again." };
  }
  return { kind: "finished" };
}
