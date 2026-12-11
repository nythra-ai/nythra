import { describe, expect, it } from "vitest";
import { LIMITS, MODELS } from "@nythra/shared";
import { budgetMode, estimateCostUsd, modelLadder, readBudget, reserveBudget, settleBudget } from "../src/lib/budget";
import { mergeLimits } from "../src/lib/config";
import { OpenRouterError, parseStream, startChat } from "../src/lib/openrouter";
import { consumeQuota, quotaChecks, refundQuota } from "../src/lib/quota";
import { cacheKey, creditsFor, normalizeSearch } from "../src/lib/tavily";
import { nextUtcMidnight, shiftDay, utcDay, utcMonth } from "../src/lib/time";
import { createTestD1 } from "./sqlite-d1";

describe("budget mode", () => {
  it("switches at 80% and at 100% of the day's budget", () => {
    expect(budgetMode(0, 0, 2, 0.8)).toBe("normal");
    expect(budgetMode(1.59, 0, 2, 0.8)).toBe("normal");
    expect(budgetMode(1.5, 0.1, 2, 0.8)).toBe("cheaper"); // reservations count too
    expect(budgetMode(1.99, 0, 2, 0.8)).toBe("cheaper");
    expect(budgetMode(2, 0, 2, 0.8)).toBe("low-power");
    expect(budgetMode(0, 0, 0, 0.8)).toBe("low-power"); // no budget = free model only
  });

  it("tries the best allowed model first and always ends on the free one", () => {
    expect(modelLadder("default", "normal").map((m) => m.id)).toEqual([MODELS.default.id, MODELS.cheaper.id, MODELS.free.id]);
    expect(modelLadder("analysis", "normal")[0]?.id).toBe(MODELS.analysis.id);
    expect(modelLadder("analysis", "cheaper").map((m) => m.id)).toEqual([MODELS.cheaper.id, MODELS.free.id]);
    expect(modelLadder("default", "low-power").map((m) => m.id)).toEqual([MODELS.free.id]);
  });

  it("estimates cost from per-million prices", () => {
    expect(estimateCostUsd(MODELS.default, 1_000_000, 0)).toBeCloseTo(MODELS.default.inputPerMillion);
    expect(estimateCostUsd(MODELS.default, 1000, 200)).toBeCloseTo(
      (1000 * MODELS.default.inputPerMillion + 200 * MODELS.default.outputPerMillion) / 1_000_000,
      8,
    );
    expect(estimateCostUsd(MODELS.free, 1000, 1000)).toBe(0);
  });

  it("reservations never let parallel calls pass the budget, and settle to the real cost", async () => {
    const { d1 } = createTestD1();
    const day = "2026-12-10";
    const outcomes = await Promise.all(Array.from({ length: 10 }, () => reserveBudget(d1, day, 0.3, 1)));
    expect(outcomes.filter(Boolean)).toHaveLength(3);
    expect(await readBudget(d1, day)).toEqual({ spent_usd: 0, reserved_usd: 0.8999999999999999 });

    await settleBudget(d1, day, 0.3, 0.05);
    const after = await readBudget(d1, day);
    expect(after.spent_usd).toBeCloseTo(0.05);
    expect(after.reserved_usd).toBeCloseTo(0.6);
    // A new day starts empty.
    expect(await readBudget(d1, "2026-12-11")).toEqual({ spent_usd: 0, reserved_usd: 0 });
  });
});

describe("daily reset", () => {
  it("days and months are UTC", () => {
    const lateJakarta = Date.parse("2026-12-10T23:59:59Z");
    expect(utcDay(lateJakarta)).toBe("2026-12-10");
    expect(utcDay(lateJakarta + 1000)).toBe("2026-12-11");
    expect(nextUtcMidnight(Date.parse("2026-12-10T08:00:00Z"))).toBe(Date.parse("2026-12-11T00:00:00Z"));
    expect(utcMonth(Date.parse("2026-12-31T23:00:00Z"))).toBe("2026-12");
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("quota", () => {
  const user = { kind: "user", userId: "u1", ipKey: "ip1" } as const;
  const guest = { kind: "guest", guestKey: "g1", ipKey: "ip1" } as const;

  it("checks the browser first, then the network, with the same amounts for everyone", () => {
    expect(quotaChecks(guest, "messages", LIMITS)).toEqual([
      { subject: "guest:g1", limit: LIMITS.user.messagesPerDay },
      { subject: "ip-guest:ip1", limit: LIMITS.ip.messagesPerDay },
    ]);
    expect(quotaChecks(guest, "research", LIMITS)).toEqual([
      { subject: "guest:g1", limit: LIMITS.user.researchPerDay },
      { subject: "ip-guest:ip1", limit: LIMITS.ip.researchPerDay },
    ]);
    // Every paid feature is open without an account.
    for (const kind of ["messages", "research", "uploads", "shieldChecks", "designReviews", "tasks", "visibilityChecks"] as const) {
      expect(quotaChecks(guest, kind, LIMITS).every((check) => check.limit > 0), kind).toBe(true);
    }
    // Without a browser cookie only the network counter applies.
    expect(quotaChecks({ kind: "guest", guestKey: null, ipKey: "ip1" }, "messages", LIMITS)).toEqual([{ subject: "ip-guest:ip1", limit: LIMITS.ip.messagesPerDay }]);
    void user;
  });

  it("is atomic under parallel requests: exactly the limit gets through", async () => {
    const { d1 } = createTestD1();
    const checks = [{ subject: "user:u1", limit: 3 }];
    const results = await Promise.all(Array.from({ length: 12 }, () => consumeQuota(d1, "messages", checks, "2026-12-10")));
    expect(results.filter((result) => result.ok)).toHaveLength(3);
    const row = await d1.prepare("SELECT count FROM quota_usage WHERE subject = 'user:u1'").first<{ count: number }>();
    expect(row?.count).toBe(3);
  });

  it("takes from all counters or none, and resets the next day", async () => {
    const { d1 } = createTestD1();
    const day = "2026-12-10";
    const person = { subject: "guest:a", limit: 5 };
    const network = { subject: "ip-guest:x", limit: 2 };
    expect((await consumeQuota(d1, "messages", [person, network], day)).ok).toBe(true);
    expect((await consumeQuota(d1, "messages", [person, network], day)).ok).toBe(true);
    const blocked = await consumeQuota(d1, "messages", [person, network], day);
    expect(blocked).toEqual({ ok: false, failed: network, index: 1 });
    // The person's counter was given back when the network one failed.
    const count = await d1.prepare("SELECT count FROM quota_usage WHERE subject = 'guest:a'").first<{ count: number }>();
    expect(count?.count).toBe(2);

    await refundQuota(d1, "messages", [person, network], day);
    expect((await consumeQuota(d1, "messages", [person, network], day)).ok).toBe(true);
    expect((await consumeQuota(d1, "messages", [person, network], "2026-12-11")).ok).toBe(true);
  });

  it("a zero limit never lets anything through", async () => {
    const { d1 } = createTestD1();
    expect((await consumeQuota(d1, "research", [{ subject: "guest:a", limit: 0 }], "2026-12-10")).ok).toBe(false);
  });
});

describe("Tavily cache key", () => {
  it("ignores case, spacing and domain order, but not depth", async () => {
    const a = await cacheKey({ query: "  Cloudflare  D1 limits ", includeDomains: ["b.com", "A.com"] });
    const b = await cacheKey({ query: "cloudflare d1 LIMITS", includeDomains: ["a.com", "b.com"] });
    const c = await cacheKey({ query: "cloudflare d1 limits", includeDomains: ["a.com", "b.com"], depth: "advanced" });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(normalizeSearch({ query: "x", maxResults: 99 }).maxResults).toBe(20);
    expect(creditsFor("basic")).toBe(1);
    expect(creditsFor("advanced")).toBe(2);
  });
});

describe("test limits", () => {
  it("only numbers override, nothing else", () => {
    const merged = mergeLimits(LIMITS, { aiBudgetUsdPerDay: 0.01, user: { messagesPerDay: 3, bogus: 9 }, guest: "x", ip: { messagesPerDay: -1 } });
    expect(merged.aiBudgetUsdPerDay).toBe(0.01);
    expect(merged.user.messagesPerDay).toBe(3);
    expect(merged.user.researchPerDay).toBe(LIMITS.user.researchPerDay);
    expect(merged.ip.messagesPerDay).toBe(LIMITS.ip.messagesPerDay);
    expect("bogus" in merged.user).toBe(false);
  });
});

describe("OpenRouter stream parsing", () => {
  const sse = (lines: string[]) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        const text = lines.join("\n");
        // Split mid-line to prove chunk boundaries do not matter.
        const bytes = new TextEncoder().encode(text);
        controller.enqueue(bytes.slice(0, 37));
        controller.enqueue(bytes.slice(37));
        controller.close();
      },
    });

  it("reads text, skips keep-alives, and takes usage and the real model from the end", async () => {
    const events = [];
    for await (const event of parseStream(
      sse([
        ": OPENROUTER PROCESSING",
        "",
        'data: {"model":"meta/muse-ember-1.1:free","choices":[{"delta":{"content":"Hel"}}]}',
        "",
        'data: {"choices":[{"delta":{"content":"lo"}}]}',
        "",
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":12,"completion_tokens":2,"cost":0.0000022}}',
        "",
        "data: [DONE]",
        "",
      ]),
    )) {
      events.push(event);
    }
    expect(events).toEqual([
      { type: "text", text: "Hel" },
      { type: "text", text: "lo" },
      { type: "done", usage: { tokensIn: 12, tokensOut: 2, costUsd: 0.0000022 }, model: "meta/muse-ember-1.1:free", finishReason: "stop" },
    ]);
  });

  it("turns a mid-stream error into an exception", async () => {
    const run = async () => {
      for await (const event of parseStream(
        sse(['data: {"choices":[{"delta":{"content":"a"}}]}', "", 'data: {"error":{"code":502,"message":"Provider disconnected"}}', ""]),
      )) {
        void event;
      }
    };
    await expect(run()).rejects.toThrow("Provider disconnected");
  });
});

describe("stalled streams", () => {
  /** A provider that starts answering, then goes silent; it stops only when the request is aborted. */
  const stallingFetch: typeof fetch = async (_input, init) => {
    const signal = init?.signal as AbortSignal;
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n'));
        signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
      },
    });
    return new Response(body, { status: 200, headers: { "X-Generation-Id": "gen-test" } });
  };

  it("gives up on a silent stream after the idle timeout, keeping what arrived", async () => {
    const started = Date.now();
    const call = await startChat({
      apiKey: "test",
      model: MODELS.default.id,
      messages: [{ role: "user", content: "hi" }],
      maxTokens: 10,
      idleTimeoutMs: 150,
      fetcher: stallingFetch,
    });
    expect(call.generationId).toBe("gen-test");
    let text = "";
    let failure: unknown = null;
    try {
      for await (const event of call.events) if (event.type === "text") text += event.text;
    } catch (error) {
      failure = error;
    }
    expect(text).toBe("Hel");
    expect(failure).toBeInstanceOf(OpenRouterError);
    expect((failure as OpenRouterError).message).toBe("The model stopped responding");
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
