/**
 * Port of App\Services\GeminiClient and GeminiResponseBlocked. Talks to the Gemini API: main model
 * first, then the configured fallbacks. A model that is out of quota, overloaded or withdrawn is
 * skipped and remembered for a while (module-level, per server instance, like Laravel's cache), so
 * later requests skip it at once. Reads Gemini's finishReason so a cut-off answer is flagged and a
 * blocked one is reported, instead of being shown as complete or locking the model for everyone.
 *
 * Server-side only: reads GEMINI_API_KEY, GEMINI_MODEL and GEMINI_FALLBACK_MODELS from process.env.
 */
import { phpTrim } from "./php";

export const ALL_MODELS_BUSY_REPLY =
  "The AI assistant has reached its usage limit for now. Please try again later. The map, suitability analysis and reports still work without it.";

/** Finish reasons that mean Gemini refused this request; another model would refuse it too. */
export const GEMINI_BLOCKED_REASONS: readonly string[] = ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "IMAGE_SAFETY"];

const BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const DEFAULT_MODEL = "gemini-2.5-flash";
const DEFAULT_FALLBACK_MODELS = "gemini-3.5-flash-lite,gemini-3.5-flash,gemini-3.8-flash";
/** Laravel's connectTimeout(10) + timeout(25): one overall limit here. */
const REQUEST_TIMEOUT_MS = 25_000;

/** PHP RuntimeException from GeminiClient: no model can answer, the key is missing, or Gemini rejected the request. */
export class GeminiRuntimeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeminiRuntimeError";
  }
}

/**
 * Gemini refused to answer this request (safety filter, recitation, blocked prompt). It is about the
 * request, not the model, so no model is put on cooldown and no other model is tried.
 */
export class GeminiResponseBlocked extends GeminiRuntimeError {
  readonly reason: string;

  constructor(reason: string) {
    super(`Gemini declined to answer (${reason}).`);
    this.name = "GeminiResponseBlocked";
    this.reason = reason;
  }
}

/** Gemini generationConfig (temperature, topP, maxOutputTokens, responseMimeType, responseSchema, …). */
export type GeminiGenerationConfig = Record<string, unknown>;

export type GeminiResult = { text: string; model: string; fallback_used: boolean; truncated: boolean };

export type GeminiStructuredResult = { data: Record<string, unknown>; model: string; fallback_used: boolean };

/** What GeminiChatService (and tests) need from a client. */
export interface GeminiGenerator {
  generate(system: string, user: string, generationConfig: GeminiGenerationConfig): Promise<GeminiResult>;
}

export type GeminiClientOptions = {
  /** Defaults to the global fetch. */
  fetch?: typeof fetch;
  /** Defaults to process.env (read on every call). */
  env?: Record<string, string | undefined>;
  /** Milliseconds clock for cooldowns; defaults to Date.now. */
  now?: () => number;
};

type GeminiPart = { text?: unknown; thought?: unknown };

type GeminiBody = {
  candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; details?: Record<string, unknown>[] };
} | null;

type GeminiResponse = { status: number; json: GeminiBody };

/** Model id → time (ms) until which it is skipped. Module-level: shared by every request on this instance. */
const unavailableUntil = new Map<string, number>();

/** Clears every model cooldown (tests). */
export function resetGeminiCooldowns(): void {
  unavailableUntil.clear();
}

const successful = (response: GeminiResponse) => response.status >= 200 && response.status < 300;

const serverError = (response: GeminiResponse) => response.status >= 500;

/** Out of quota, overloaded, or no longer offered: worth trying the next model. */
function isUnavailable(response: GeminiResponse): boolean {
  if (response.status === 429 || serverError(response) || response.status === 404) {
    return true;
  }

  return /no longer available|not found|not supported|deprecated/i.test(String(response.json?.error?.message ?? ""));
}

/**
 * How long to skip a model: until its quota resets (Google's retry delay, 30 s to a day), a minute when
 * it is overloaded or answered with nothing, a day when it is no longer offered.
 */
function cooldownSeconds(response: GeminiResponse): number {
  if (response.status === 429) {
    const details = Array.isArray(response.json?.error?.details) ? response.json.error.details : [];
    const retryInfo = details.find((detail) => detail?.["@type"] === "type.googleapis.com/google.rpc.RetryInfo");
    const retryDelay = retryInfo?.retryDelay ?? "60s";
    // PHP (int) "17s" is 17
    const seconds = Math.trunc(parseFloat(String(retryDelay))) || 0;

    return Math.min(Math.max(seconds, 30), 86400);
  }

  return serverError(response) || successful(response) ? 60 : 86400;
}

function stripJsonFence(text: string): string {
  return phpTrim(phpTrim(text).replace(/^```(?:json)?\s*|\s*```$/g, ""));
}

export class GeminiClient implements GeminiGenerator {
  static readonly ALL_MODELS_BUSY_REPLY = ALL_MODELS_BUSY_REPLY;

  private readonly fetchImpl: typeof fetch;

  private readonly env: Record<string, string | undefined> | undefined;

  private readonly now: () => number;

  constructor(options: GeminiClientOptions = {}) {
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
    this.env = options.env;
    this.now = options.now ?? Date.now;
  }

  private config(): Record<string, string | undefined> {
    return this.env ?? process.env;
  }

  /**
   * @throws GeminiResponseBlocked when Gemini refuses to answer this request
   * @throws GeminiRuntimeError when no model can answer (message ALL_MODELS_BUSY_REPLY), the key is missing,
   *         or Gemini rejects the request (its error message)
   */
  async generate(system: string, user: string, generationConfig: GeminiGenerationConfig): Promise<GeminiResult> {
    const apiKey = this.config().GEMINI_API_KEY;

    if (typeof apiKey !== "string" || apiKey === "") {
      throw new GeminiRuntimeError("Gemini API key is not configured.");
    }

    const models = this.models();
    for (let index = 0; index < models.length; index++) {
      const model = models[index];

      if ((unavailableUntil.get(model) ?? 0) > this.now()) {
        continue;
      }

      let response: GeminiResponse;
      try {
        response = await this.request(apiKey, model, system, user, generationConfig);
      } catch {
        // Could not connect or timed out (Laravel's ConnectionException)
        this.markUnavailable(model, 30);

        continue;
      }

      if (successful(response)) {
        const candidate = response.json?.candidates?.[0];
        const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
        const text = parts
          .filter((part) => !part?.thought)
          .map((part) => (part?.text == null ? "" : String(part.text)))
          .join("");
        const finishReason = candidate?.finishReason ?? null;

        if (phpTrim(text) !== "") {
          return { text, model, fallback_used: index > 0, truncated: finishReason === "MAX_TOKENS" };
        }

        // Refused because of what was asked: say so, and keep the model available for others
        const blockReason = response.json?.promptFeedback?.blockReason ?? null;
        if (blockReason || (finishReason !== null && GEMINI_BLOCKED_REASONS.includes(finishReason))) {
          throw new GeminiResponseBlocked(String(blockReason ?? finishReason));
        }

        // Thinking used the whole output budget on this question: try the next model, no cooldown
        if (finishReason === "MAX_TOKENS") {
          continue;
        }
      }

      if (successful(response) || isUnavailable(response)) {
        this.markUnavailable(model, cooldownSeconds(response));

        continue;
      }

      // Anything else (e.g. an invalid API key) fails the same way on every model
      throw new GeminiRuntimeError(response.json?.error?.message ?? "Gemini request failed.");
    }

    throw new GeminiRuntimeError(ALL_MODELS_BUSY_REPLY);
  }

  /**
   * Ask Gemini for JSON that follows the given response schema (Gemini structured output).
   *
   * @param schema OpenAPI-style schema (type OBJECT, properties, enum, required)
   * @throws GeminiRuntimeError "The AI did not return valid JSON." for a cut-off or unparsable answer
   */
  async generateStructured(system: string, user: string, schema: Record<string, unknown>): Promise<GeminiStructuredResult> {
    const result = await this.generate(system, user, {
      temperature: 0,
      maxOutputTokens: 2048,
      responseMimeType: "application/json",
      responseSchema: schema,
    });

    // A cut-off JSON answer cannot be trusted even if it happens to parse
    let data: unknown = null;
    if (!result.truncated) {
      try {
        data = JSON.parse(stripJsonFence(result.text));
      } catch {
        data = null;
      }
    }

    // PHP is_array(): a JSON object or list
    if (data === null || typeof data !== "object") {
      throw new GeminiRuntimeError("The AI did not return valid JSON.");
    }

    return { data: data as Record<string, unknown>, model: result.model, fallback_used: result.fallback_used };
  }

  /** Model ids to try, in order: GEMINI_MODEL (default gemini-2.5-flash), then GEMINI_FALLBACK_MODELS. */
  models(): string[] {
    const env = this.config();
    const main = env.GEMINI_MODEL ?? DEFAULT_MODEL;
    const fallbacks = (env.GEMINI_FALLBACK_MODELS ?? DEFAULT_FALLBACK_MODELS).split(",");

    return [...new Set([main, ...fallbacks].map((model) => phpTrim(model)).filter((model) => model !== "" && model !== "0"))];
  }

  private markUnavailable(model: string, seconds: number): void {
    unavailableUntil.set(model, this.now() + seconds * 1000);
  }

  private async request(apiKey: string, model: string, system: string, user: string, generationConfig: GeminiGenerationConfig): Promise<GeminiResponse> {
    // Open-weight Gemma models take no separate system instruction: send it with the question
    const separateSystem = !model.startsWith("gemma-");

    const payload: Record<string, unknown> = {
      contents: [{ role: "user", parts: [{ text: separateSystem ? user : `${system}\n\n${user}` }] }],
      generationConfig,
    };

    if (separateSystem) {
      payload.systemInstruction = { parts: [{ text: system }] };
    }

    const response = await this.fetchImpl(`${BASE_URL}/models/${model}:generateContent`, {
      method: "POST",
      // Key in a header, not the URL, so it never appears in error messages or logs
      headers: { Accept: "application/json", "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });

    const body = await response.text();
    let json: GeminiBody = null;
    try {
      json = body === "" ? null : (JSON.parse(body) as GeminiBody);
    } catch {
      json = null;
    }

    return { status: response.status, json };
  }
}
