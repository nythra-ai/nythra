import { describe, expect, it } from "vitest";
import { hmacHex, randomToken, sha256Hex, sixDigitCode, timingSafeEqual } from "../src/lib/crypto";
import { normalizeEmail } from "../src/lib/email-address";
import { evaluate, rateLimitKey, windowStart } from "../src/lib/rate-limit";
import { isAllowedMutation } from "../src/lib/guard";
import { readConfig } from "../src/lib/config";

describe("sixDigitCode", () => {
  it("always gives six digits, keeping leading zeros", () => {
    expect(sixDigitCode(() => Uint32Array.of(42))).toBe("000042");
    for (let i = 0; i < 500; i++) expect(sixDigitCode()).toMatch(/^\d{6}$/);
  });

  it("draws again instead of skewing the top of the range", () => {
    const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
    const draws = [limit, 0xffffffff, 123456];
    let calls = 0;
    const code = sixDigitCode((buffer) => {
      buffer[0] = draws[calls++] ?? 0;
      return buffer;
    });
    expect(calls).toBe(3);
    expect(code).toBe("123456");
  });
});

describe("hashing", () => {
  it("sha256 and hmac match known vectors", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    // RFC 4231 test case 2.
    expect(await hmacHex("Jefe", "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });

  it("tokens are url-safe and unique", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const token = randomToken(32);
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      seen.add(token);
    }
    expect(seen.size).toBe(200);
  });

  it("timingSafeEqual only says yes for identical strings", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
  });
});

describe("normalizeEmail", () => {
  it("trims and lowercases real addresses", () => {
    expect(normalizeEmail("  Ada@Example.COM ")).toBe("ada@example.com");
    expect(normalizeEmail("a.b+tag@sub.example.co")).toBe("a.b+tag@sub.example.co");
  });

  it("rejects things that are not addresses", () => {
    for (const bad of ["", "ada", "ada@", "@example.com", "ada@example", "a b@example.com", "ada@ex..com", 42, null]) {
      expect(normalizeEmail(bad)).toBeNull();
    }
    expect(normalizeEmail(`${"a".repeat(65)}@example.com`)).toBeNull();
  });
});

describe("rate limit windows", () => {
  const hour = 60 * 60 * 1000;

  it("keys change exactly at the window edge", () => {
    const start = 10 * hour;
    expect(windowStart(start + 5, hour)).toBe(start);
    expect(rateLimitKey("s", "x", start + hour - 1, hour)).toBe(rateLimitKey("s", "x", start, hour));
    expect(rateLimitKey("s", "x", start + hour, hour)).not.toBe(rateLimitKey("s", "x", start, hour));
  });

  it("allows up to the limit and says when to retry", () => {
    const now = 10 * hour + 15 * 60 * 1000;
    expect(evaluate(5, 5, now, hour).allowed).toBe(true);
    const blocked = evaluate(6, 5, now, hour);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(45 * 60);
  });
});

describe("CSRF guard", () => {
  const base = {
    method: "POST",
    contentType: "application/json",
    origin: "https://nythra.app" as string | undefined,
    secFetchSite: undefined as string | undefined,
    requestOrigin: "https://nythra.app",
    allowedOrigins: [] as string[],
  };

  it("lets reads through", () => {
    expect(isAllowedMutation({ ...base, method: "GET", origin: "https://evil.example", contentType: undefined })).toBe(true);
  });

  it("accepts same-origin and configured origins", () => {
    expect(isAllowedMutation(base)).toBe(true);
    expect(isAllowedMutation({ ...base, origin: "http://localhost:3210", allowedOrigins: ["http://localhost:3210"] })).toBe(
      true,
    );
    expect(isAllowedMutation({ ...base, origin: undefined, secFetchSite: "same-origin" })).toBe(true);
  });

  it("blocks foreign origins, form posts and unknown senders", () => {
    expect(isAllowedMutation({ ...base, origin: "https://evil.example" })).toBe(false);
    expect(isAllowedMutation({ ...base, contentType: "application/x-www-form-urlencoded" })).toBe(false);
    expect(isAllowedMutation({ ...base, contentType: "text/plain" })).toBe(false);
    expect(isAllowedMutation({ ...base, origin: undefined })).toBe(false);
    expect(isAllowedMutation({ ...base, origin: undefined, secFetchSite: "cross-site" })).toBe(false);
  });
});

describe("readConfig fails closed", () => {
  it("turns everything off when nothing is set", () => {
    const config = readConfig({ APP_VERSION: "x" });
    expect(config.sessionSecret).toBeNull();
    expect(config.turnstile).toBeNull();
    expect(config.email).toBeNull();
    expect(config.google).toBeNull();
    expect(config.isDev).toBe(false);
  });

  it("refuses a short session secret", () => {
    expect(readConfig({ APP_VERSION: "x", SESSION_SECRET: "short" }).sessionSecret).toBeNull();
  });

  it("needs Resend in production but not in development", () => {
    expect(readConfig({ APP_VERSION: "x", ENVIRONMENT: "production" }).email).toBeNull();
    expect(readConfig({ APP_VERSION: "x", ENVIRONMENT: "development" }).email).not.toBeNull();
    expect(readConfig({ APP_VERSION: "x", RESEND_API_KEY: "re_x" }).email?.resendKey).toBe("re_x");
  });

  it("keeps only well-formed origins, first one is primary", () => {
    const config = readConfig({ APP_VERSION: "x", APP_ORIGIN: " https://nythra.app/ ,javascript:alert(1), http://localhost:3210" });
    expect(config.allowedOrigins).toEqual(["https://nythra.app", "http://localhost:3210"]);
    expect(config.primaryOrigin).toBe("https://nythra.app");
  });

  it("needs both halves of a key pair", () => {
    expect(readConfig({ APP_VERSION: "x", TURNSTILE_SITE_KEY: "a" }).turnstile).toBeNull();
    expect(readConfig({ APP_VERSION: "x", GOOGLE_CLIENT_ID: "a" }).google).toBeNull();
  });
});
