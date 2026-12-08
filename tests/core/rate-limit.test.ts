import { beforeEach, describe, expect, it } from "vitest";
import { clientKey, hitRateLimit, RATE_LIMITS, rateLimit, rateLimitKey, resetRateLimits, TOO_MANY_ATTEMPTS } from "@/lib/core/rate-limit";

beforeEach(() => {
  resetRateLimits();
});

const RULE = { bucket: "test", limit: 3, windowSeconds: 60 };

describe("rateLimit", () => {
  it("lets `limit` requests through per window, then answers Laravel's 429", async () => {
    const start = 1_700_000_000_000;
    for (let i = 0; i < 3; i++) {
      expect(rateLimit("test:1.2.3.4", RULE, start + i * 1000)).toBeNull();
    }

    const response = rateLimit("test:1.2.3.4", RULE, start + 20_000);
    expect(response).not.toBeNull();
    expect(response!.status).toBe(429);
    expect(await response!.json()).toStrictEqual({ message: "Too Many Attempts." });
    expect(response!.headers.get("content-type")).toContain("application/json");
    expect(response!.headers.get("retry-after")).toBe("40");
    expect(response!.headers.get("x-ratelimit-limit")).toBe("3");
    expect(response!.headers.get("x-ratelimit-remaining")).toBe("0");
    expect(response!.headers.get("x-ratelimit-reset")).toBe(String(Math.ceil((start + 60_000) / 1000)));
    expect(TOO_MANY_ATTEMPTS).toBe("Too Many Attempts.");
  });

  it("starts a new window once the first one has passed (fixed window from the first hit)", () => {
    const start = 0;
    for (let i = 0; i < 3; i++) {
      rateLimit("k", RULE, start);
    }
    expect(rateLimit("k", RULE, start + 59_999)).not.toBeNull();
    expect(rateLimit("k", RULE, start + 60_000)).toBeNull();
    expect(hitRateLimit("k", RULE, start + 60_001)).toMatchObject({ allowed: true, remaining: 1 });
  });

  it("does not count rejected requests", () => {
    for (let i = 0; i < 3; i++) {
      rateLimit("k", RULE, 0);
    }
    for (let i = 0; i < 10; i++) {
      expect(rateLimit("k", RULE, 1000)).not.toBeNull();
    }
    expect(rateLimit("k", RULE, 60_000)).toBeNull();
  });

  it("counts each key separately", () => {
    for (let i = 0; i < 3; i++) {
      rateLimit("a", RULE, 0);
    }
    expect(rateLimit("a", RULE, 0)).not.toBeNull();
    expect(rateLimit("b", RULE, 0)).toBeNull();
  });

  it("reports the remaining attempts", () => {
    expect(hitRateLimit("k", RULE, 0)).toStrictEqual({ allowed: true, limit: 3, remaining: 2, retryAfter: null });
    hitRateLimit("k", RULE, 0);
    hitRateLimit("k", RULE, 0);
    expect(hitRateLimit("k", RULE, 30_500)).toStrictEqual({ allowed: false, limit: 3, remaining: 0, retryAfter: 30 });
  });

  it("uses the chatbot limiter's own message", async () => {
    const rule = RATE_LIMITS.chatbot;
    for (let i = 0; i < 20; i++) {
      expect(rateLimit("chatbot:u1", rule, 0)).toBeNull();
    }
    const response = rateLimit("chatbot:u1", rule, 0)!;
    expect(response.status).toBe(429);
    expect(await response.json()).toStrictEqual({ message: "You are sending questions too quickly. Please wait a minute and try again." });
  });
});

describe("RATE_LIMITS", () => {
  it("keeps Laravel's limits for the Gemini routes", () => {
    expect(RATE_LIMITS.chatbot).toMatchObject({ bucket: "chatbot", limit: 20, windowSeconds: 60 });
    expect(RATE_LIMITS.mapInterpret).toMatchObject({ bucket: "throttle", limit: 30, windowSeconds: 60 });
    expect(RATE_LIMITS.reportGenerate).toMatchObject({ bucket: "throttle", limit: 10, windowSeconds: 60 });
    expect(RATE_LIMITS.mapInterpret.message).toBeUndefined();
    expect(RATE_LIMITS.reportGenerate.message).toBeUndefined();
  });
});

describe("clientKey and rateLimitKey", () => {
  it("takes the first x-forwarded-for hop", () => {
    expect(clientKey(new Request("http://x", { headers: { "x-forwarded-for": " 203.0.113.7 , 10.0.0.1" } }))).toBe("203.0.113.7");
    expect(clientKey(new Headers({ "x-forwarded-for": "198.51.100.2" }))).toBe("198.51.100.2");
  });

  it("falls back to 'unknown'", () => {
    expect(clientKey(new Request("http://x"))).toBe("unknown");
    expect(clientKey(new Headers({ "x-forwarded-for": " , 10.0.0.1" }))).toBe("unknown");
  });

  it("counts per signed-in user, else per client IP, within the rule's bucket", () => {
    const request = new Request("http://x", { headers: { "x-forwarded-for": "203.0.113.7" } });
    expect(rateLimitKey(RATE_LIMITS.chatbot, request, "user-1")).toBe("chatbot:user-1");
    expect(rateLimitKey(RATE_LIMITS.chatbot, request)).toBe("chatbot:203.0.113.7");
    expect(rateLimitKey(RATE_LIMITS.mapInterpret, request, null)).toBe("throttle:203.0.113.7");
  });
});
