/**
 * A hard deadline. AbortSignal.timeout alone is not enough: a host that never answers can keep
 * fetch waiting for minutes. This gives up on time and aborts the request.
 */
export function withDeadline<T>(work: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort(new Error("deadline"));
      reject(new Error("deadline"));
    }, ms);
  });
  return Promise.race([work(controller.signal), deadline]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}
