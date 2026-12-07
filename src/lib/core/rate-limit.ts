/**
 * In-memory fixed-window rate limiter (per server instance), with Laravel's ThrottleRequests semantics:
 * the window starts at the first hit and lasts `windowSeconds`; a request over the limit is rejected
 * without being counted; the rejection is a 429 JSON response with Laravel's message.
 *
 * Only the Gemini routes are limited (domain-common): chatbot (the 'chatbot' limiter in
 * AppServiceProvider), map interpret (throttle:30,1) and report generate (throttle:10,1).
 *
 * Usage in a route handler:
 *   const limited = rateLimit(rateLimitKey(RATE_LIMITS.chatbot, request, user?.id), RATE_LIMITS.chatbot);
 *   if (limited) return limited;
 */

/** ThrottleRequestsException's message for limits without their own response. */
export const TOO_MANY_ATTEMPTS = "Too Many Attempts.";

export type RateLimitRule = {
  /** Counter namespace: requests with the same bucket and client share one counter. */
  bucket: string;
  limit: number;
  windowSeconds: number;
  /** The limiter's own 429 message; TOO_MANY_ATTEMPTS when absent. */
  message?: string;
};

/**
 * Laravel's limits for the Gemini routes. Laravel keys every unnamed `throttle:N,1` middleware by the
 * same user/IP signature, so map interpret and report generate share one counter ("throttle" bucket),
 * each checked against its own limit; the named 'chatbot' limiter has its own counter.
 */
export const RATE_LIMITS: Readonly<{ chatbot: RateLimitRule; mapInterpret: RateLimitRule; reportGenerate: RateLimitRule }> = {
  /** POST /api/chatbot: 20 questions per minute per signed-in user or IP. */
  chatbot: {
    bucket: "chatbot",
    limit: 20,
    windowSeconds: 60,
    message: "You are sending questions too quickly. Please wait a minute and try again.",
  },
  /** POST /api/map/interpret: throttle:30,1. */
  mapInterpret: { bucket: "throttle", limit: 30, windowSeconds: 60 },
  /** POST /api/reports/generate: throttle:10,1. */
  reportGenerate: { bucket: "throttle", limit: 10, windowSeconds: 60 },
};

export type RateLimitOutcome = {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the window resets, when rejected; null when allowed. */
  retryAfter: number | null;
};

type Counter = { hits: number; resetAt: number };

/** key → counter. Module-level: shared by every request on this server instance. */
const counters = new Map<string, Counter>();

const PURGE_THRESHOLD = 10_000;

/** Clears every counter (tests). */
export function resetRateLimits(): void {
  counters.clear();
}

function purgeExpired(now: number): void {
  for (const [key, counter] of counters) {
    if (counter.resetAt <= now) {
      counters.delete(key);
    }
  }
}

/** Counts one request for `key` under `rule` and says whether it may go through. */
export function hitRateLimit(key: string, rule: RateLimitRule, now: number = Date.now()): RateLimitOutcome {
  if (counters.size > PURGE_THRESHOLD) {
    purgeExpired(now);
  }

  let counter = counters.get(key);
  if (counter && counter.resetAt <= now) {
    counters.delete(key);
    counter = undefined;
  }

  if (counter && counter.hits >= rule.limit) {
    return { allowed: false, limit: rule.limit, remaining: 0, retryAfter: Math.max(0, Math.ceil((counter.resetAt - now) / 1000)) };
  }

  if (!counter) {
    counter = { hits: 0, resetAt: now + rule.windowSeconds * 1000 };
    counters.set(key, counter);
  }
  counter.hits += 1;

  return { allowed: true, limit: rule.limit, remaining: Math.max(0, rule.limit - counter.hits), retryAfter: null };
}

/**
 * Counts one request; returns null when it may go through, or the 429 response to return as-is:
 * `{"message": rule.message ?? "Too Many Attempts."}` with Retry-After and X-RateLimit-* headers.
 */
export function rateLimit(key: string, rule: RateLimitRule, now: number = Date.now()): Response | null {
  const outcome = hitRateLimit(key, rule, now);
  if (outcome.allowed) {
    return null;
  }

  const retryAfter = outcome.retryAfter ?? 0;

  return Response.json(
    { message: rule.message ?? TOO_MANY_ATTEMPTS },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfter),
        "X-RateLimit-Limit": String(rule.limit),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": String(Math.ceil(now / 1000) + retryAfter),
      },
    },
  );
}

/**
 * The client's IP: the first x-forwarded-for hop, else 'unknown'.
 *
 * Relies on Vercel overwriting x-forwarded-for with the real client IP (it does not pass on a value the
 * client sent). Behind another proxy, or when run without one, the header can be spoofed, so a client
 * could pick its own rate-limit key.
 */
export function clientKey(request: Request | Headers): string {
  const headers = request instanceof Headers ? request : request.headers;
  const firstHop = (headers.get("x-forwarded-for") ?? "").split(",")[0].trim();

  return firstHop === "" ? "unknown" : firstHop;
}

/** Laravel's limiter key: the rule's bucket plus the signed-in user's id, else the client IP. */
export function rateLimitKey(rule: RateLimitRule, request: Request | Headers, userId?: string | null): string {
  return `${rule.bucket}:${userId ?? clientKey(request)}`;
}
