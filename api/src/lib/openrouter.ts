/**
 * OpenRouter chat completions, streamed. Retries only before the answer starts, never mid-answer
 * (a retry then would bill twice). Cost comes from OpenRouter's own usage report.
 */

import { withDeadline } from "./deadline";

/** A message: text, or (for vision models) text and images. */
export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string | ContentPart[] };

export type ChatUsage = { tokensIn: number; tokensOut: number; costUsd: number | null };

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "done"; usage: ChatUsage | null; model: string | null; finishReason: string | null };

export class OpenRouterError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const RETRY_STATUS = new Set([408, 429, 500, 502, 503]);
const BACKOFF_MS = [600, 1800];

export type ChatRequest = {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  maxTokens: number;
  /** Switch off hidden reasoning tokens. */
  noReasoning?: boolean;
  /** Cancels the call (Stop button, client gone). */
  signal?: AbortSignal;
  /** Public origin, sent as attribution. */
  referer?: string | null;
  /** Longest wait for the answer to start, in ms. */
  startTimeoutMs?: number;
  /** Longest whole call, in ms. */
  totalTimeoutMs?: number;
  /** Longest silence once the answer has started, in ms (OpenRouter sends keep-alive comments meanwhile). */
  idleTimeoutMs?: number;
  fetcher?: typeof fetch;
};

export type StartedChat = { generationId: string | null; events: AsyncGenerator<StreamEvent> };

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

async function errorFrom(response: Response): Promise<OpenRouterError> {
  let message = `OpenRouter answered ${response.status}`;
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    if (body.error?.message) message = body.error.message;
  } catch {
    // keep the status message
  }
  return new OpenRouterError(response.status, message, RETRY_STATUS.has(response.status));
}

/** Parses an SSE body into events. Exported for unit tests. */
export async function* parseStream(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let usage: ChatUsage | null = null;
  let model: string | null = null;
  let finishReason: string | null = null;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).replace(/\r$/, "");
        buffer = buffer.slice(newline + 1);
        // Blank lines end events; lines starting with ":" are keep-alive comments.
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") {
          yield { type: "done", usage, model, finishReason };
          return;
        }
        let chunk: {
          model?: string;
          error?: { code?: number; message?: string };
          choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
        };
        try {
          chunk = JSON.parse(data);
        } catch {
          continue;
        }
        if (chunk.error) {
          throw new OpenRouterError(chunk.error.code ?? 502, chunk.error.message ?? "The model stopped with an error", false);
        }
        if (chunk.model) model = chunk.model;
        const choice = chunk.choices?.[0];
        if (choice?.finish_reason) finishReason = choice.finish_reason;
        const text = choice?.delta?.content;
        if (text) yield { type: "text", text };
        if (chunk.usage) {
          usage = {
            tokensIn: chunk.usage.prompt_tokens ?? 0,
            tokensOut: chunk.usage.completion_tokens ?? 0,
            costUsd: typeof chunk.usage.cost === "number" ? chunk.usage.cost : null,
          };
        }
      }
    }
    // The stream ended without [DONE] (connection dropped): report what we have.
    yield { type: "done", usage, model, finishReason };
  } finally {
    reader.releaseLock();
  }
}

/** Starts a streamed completion. Resolves once the answer has started, with its events. */
export async function startChat(request: ChatRequest): Promise<StartedChat> {
  const fetcher = request.fetcher ?? fetch;
  const total = AbortSignal.timeout(request.totalTimeoutMs ?? 120_000);
  const signal = request.signal ? AbortSignal.any([request.signal, total]) : total;

  for (let attempt = 0; ; attempt++) {
    const startTimer = AbortSignal.timeout(request.startTimeoutMs ?? 30_000);
    const controller = new AbortController();
    const onAbort = () => controller.abort(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    const onStartTimeout = () => controller.abort(new OpenRouterError(504, "The model took too long to start", true));
    startTimer.addEventListener("abort", onStartTimeout, { once: true });

    let response: Response;
    try {
      response = await fetcher(ENDPOINT, {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${request.apiKey}`,
          "Content-Type": "application/json",
          ...(request.referer ? { "HTTP-Referer": request.referer } : {}),
          "X-OpenRouter-Title": "Nythra",
        },
        body: JSON.stringify({
          model: request.model,
          messages: request.messages,
          max_tokens: request.maxTokens,
          ...(request.noReasoning ? { reasoning: { enabled: false } } : {}),
          stream: true,
        }),
      });
    } catch (error) {
      startTimer.removeEventListener("abort", onStartTimeout);
      signal.removeEventListener("abort", onAbort);
      if (signal.aborted) throw signal.reason;
      const failure =
        error instanceof OpenRouterError ? error : new OpenRouterError(0, "OpenRouter could not be reached", true);
      if (failure.retryable && attempt < BACKOFF_MS.length) {
        await sleep(BACKOFF_MS[attempt]!, signal);
        continue;
      }
      throw failure;
    }
    startTimer.removeEventListener("abort", onStartTimeout);

    if (!response.ok || !response.body) {
      signal.removeEventListener("abort", onAbort);
      const failure = await errorFrom(response);
      if (failure.retryable && attempt < BACKOFF_MS.length) {
        const retryAfter = Number(response.headers.get("Retry-After"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : BACKOFF_MS[attempt]!, signal);
        continue;
      }
      throw failure;
    }

    const generationId = response.headers.get("X-Generation-Id");
    // A stream that goes silent is given up on, instead of leaving the person waiting for the total timeout.
    const idleMs = request.idleTimeoutMs ?? 45_000;
    let idle: ReturnType<typeof setTimeout> | null = null;
    const disarm = () => {
      if (idle !== null) clearTimeout(idle);
    };
    const arm = () => {
      disarm();
      idle = setTimeout(() => controller.abort(new OpenRouterError(504, "The model stopped responding", false)), idleMs);
    };
    arm();
    const body = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, stream) {
          arm();
          stream.enqueue(chunk);
        },
      }),
    );
    const events = (async function* () {
      try {
        yield* parseStream(body);
      } finally {
        disarm();
        signal.removeEventListener("abort", onAbort);
      }
    })();
    return { generationId, events };
  }
}

/**
 * Reads the real cost of a finished or cancelled generation. Used when the stream ended without
 * a usage report (Stop, dropped connection). Returns null if OpenRouter has no figure yet.
 */
export async function fetchGenerationCost(
  apiKey: string,
  generationId: string,
  fetcher: typeof fetch = fetch,
): Promise<ChatUsage | null> {
  for (const wait of [1000, 3000, 6000]) {
    await sleep(wait);
    try {
      const response = await withDeadline(
        (signal) =>
          fetcher(`https://openrouter.ai/api/v1/generation?id=${encodeURIComponent(generationId)}`, {
            headers: { Authorization: `Bearer ${apiKey}` },
            signal,
          }),
        10_000,
      );
      if (!response.ok) continue;
      const { data } = (await withDeadline(() => response.json(), 10_000)) as {
        data?: { total_cost?: number; tokens_prompt?: number; tokens_completion?: number; native_tokens_prompt?: number; native_tokens_completion?: number };
      };
      if (data && typeof data.total_cost === "number") {
        return {
          tokensIn: data.native_tokens_prompt ?? data.tokens_prompt ?? 0,
          tokensOut: data.native_tokens_completion ?? data.tokens_completion ?? 0,
          costUsd: data.total_cost,
        };
      }
    } catch {
      // try again
    }
  }
  return null;
}
