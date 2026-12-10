const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** Turnstile tokens are at most 2048 characters. */
const MAX_TOKEN_LENGTH = 2048;

/**
 * Checks a Turnstile token with Cloudflare. Any failure to get a clear "yes"
 * (bad token, network error, odd response) is a "no".
 */
export async function verifyTurnstile(secretKey: string, token: unknown, ip: string | null): Promise<boolean> {
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_LENGTH) return false;
  try {
    const body: Record<string, string> = { secret: secretKey, response: token };
    if (ip) body.remoteip = ip;
    const response = await fetch(SITEVERIFY, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      // No answer in time is a "no", like any other failure.
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return false;
    const result = (await response.json()) as { success?: unknown };
    return result.success === true;
  } catch {
    return false;
  }
}
