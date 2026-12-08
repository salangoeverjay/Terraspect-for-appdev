import { beforeEach, describe, expect, it } from "vitest";
import {
  ALL_MODELS_BUSY_REPLY,
  GEMINI_BLOCKED_REASONS,
  GeminiClient,
  GeminiResponseBlocked,
  GeminiRuntimeError,
  resetGeminiCooldowns,
} from "@/lib/core/gemini-client";

type Call = { url: string; init: RequestInit; model: string; body: Record<string, unknown> };
type Reply = Response | Error | ((call: Call) => Response);

const ENV = { GEMINI_API_KEY: "test-key", GEMINI_MODEL: "model-a", GEMINI_FALLBACK_MODELS: "model-b, model-c" };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const answer = (text: string, finishReason = "STOP") => json({ candidates: [{ content: { parts: [{ text }] }, finishReason }] });

const quota = (retryDelay?: string) =>
  json(
    {
      error: {
        code: 429,
        message: "Resource has been exhausted (e.g. check quota).",
        details: retryDelay ? [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay }] : [],
      },
    },
    429,
  );

/** A fake fetch answering each model from its own queue of replies (the last reply repeats). */
function fakeFetch(replies: Record<string, Reply[]>) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const model = /models\/([^:]+):generateContent/.exec(url)?.[1] ?? "";
    const call = { url, init, model, body: JSON.parse(String(init.body)) };
    calls.push(call);
    const queue = replies[model] ?? [json({ error: { message: `unexpected model ${model}` } }, 400)];
    const reply = queue.length > 1 ? queue.shift()! : queue[0];
    if (reply instanceof Error) {
      throw reply;
    }
    return typeof reply === "function" ? reply(call) : reply.clone();
  }) as typeof fetch;

  return { fetchImpl, calls, models: () => calls.map((c) => c.model) };
}

function client(replies: Record<string, Reply[]>, options: { env?: Record<string, string | undefined>; now?: () => number } = {}) {
  const fake = fakeFetch(replies);
  return { ...fake, gemini: new GeminiClient({ fetch: fake.fetchImpl, env: options.env ?? ENV, now: options.now }) };
}

beforeEach(() => {
  resetGeminiCooldowns();
});

describe("GeminiClient.models", () => {
  it("tries the main model, then the fallbacks, without blanks or duplicates", () => {
    expect(new GeminiClient({ env: { GEMINI_MODEL: "a", GEMINI_FALLBACK_MODELS: " b ,, a, c " } }).models()).toEqual(["a", "b", "c"]);
  });

  it("uses Laravel's defaults when the variables are not set", () => {
    expect(new GeminiClient({ env: {} }).models()).toEqual(["gemini-2.5-flash", "gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.8-flash"]);
  });

  it("skips an empty main model", () => {
    expect(new GeminiClient({ env: { GEMINI_MODEL: "", GEMINI_FALLBACK_MODELS: "b" } }).models()).toEqual(["b"]);
  });
});

describe("GeminiClient.generate", () => {
  it("returns the first model's answer without its thinking parts", async () => {
    const { gemini, calls } = client({
      "model-a": [json({ candidates: [{ content: { parts: [{ text: "thinking", thought: true }, { text: "Hello " }, { text: "there" }] }, finishReason: "STOP" }] })],
    });

    const result = await gemini.generate("system text", "user text", { temperature: 0.1 });

    expect(result).toStrictEqual({ text: "Hello there", model: "model-a", fallback_used: false, truncated: false });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/model-a:generateContent");
    expect(calls[0].init.method).toBe("POST");
    const headers = new Headers(calls[0].init.headers);
    expect(headers.get("x-goog-api-key")).toBe("test-key");
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("accept")).toBe("application/json");
    expect(calls[0].url).not.toContain("test-key");
    expect(calls[0].body).toStrictEqual({
      contents: [{ role: "user", parts: [{ text: "user text" }] }],
      generationConfig: { temperature: 0.1 },
      systemInstruction: { parts: [{ text: "system text" }] },
    });
  });

  it("sends the system prompt with the question to Gemma models", async () => {
    const { gemini, calls } = client({ "gemma-3": [answer("ok")] }, { env: { GEMINI_API_KEY: "k", GEMINI_MODEL: "gemma-3", GEMINI_FALLBACK_MODELS: "" } });
    await gemini.generate("sys", "question", {});
    expect(calls[0].body).toStrictEqual({ contents: [{ role: "user", parts: [{ text: "sys\n\nquestion" }] }], generationConfig: {} });
  });

  it("falls back to the next model when the first is out of quota (429)", async () => {
    const { gemini, models } = client({ "model-a": [quota("45s")], "model-b": [answer("from b")] });
    const result = await gemini.generate("s", "u", {});
    expect(result).toStrictEqual({ text: "from b", model: "model-b", fallback_used: true, truncated: false });
    expect(models()).toEqual(["model-a", "model-b"]);
  });

  it("skips a model on cooldown after a 429 until Google's retry delay has passed", async () => {
    let now = 1_000_000;
    const { gemini, models, calls } = client({ "model-a": [quota("45s"), answer("a is back")], "model-b": [answer("from b")] }, { now: () => now });

    await gemini.generate("s", "u", {});
    calls.length = 0;
    now += 44_000;
    expect((await gemini.generate("s", "u", {})).model).toBe("model-b");
    expect(models()).toEqual(["model-b"]);

    calls.length = 0;
    now += 2_000;
    expect((await gemini.generate("s", "u", {})).model).toBe("model-a");
  });

  it("keeps a model on cooldown for at least 30 seconds and 60 when no retry delay is given", async () => {
    let now = 0;
    const { gemini, models, calls } = client({ "model-a": [quota("5s"), quota(), answer("a")], "model-b": [answer("b")] }, { now: () => now });

    await gemini.generate("s", "u", {});
    now += 29_000;
    calls.length = 0;
    await gemini.generate("s", "u", {});
    expect(models()).toEqual(["model-b"]);

    now += 1_000;
    calls.length = 0;
    await gemini.generate("s", "u", {}); // 30 s: model-a tried again, 429 with no delay → 60 s
    expect(models()).toEqual(["model-a", "model-b"]);

    now += 59_000;
    calls.length = 0;
    await gemini.generate("s", "u", {});
    expect(models()).toEqual(["model-b"]);

    now += 1_000;
    calls.length = 0;
    expect((await gemini.generate("s", "u", {})).model).toBe("model-a");
  });

  it("shares cooldowns between client instances (module level, like Laravel's cache)", async () => {
    const first = client({ "model-a": [quota("120s")], "model-b": [answer("b")] });
    await first.gemini.generate("s", "u", {});
    const second = client({ "model-a": [answer("a")], "model-b": [answer("b")] });
    expect((await second.gemini.generate("s", "u", {})).model).toBe("model-b");
    expect(second.models()).toEqual(["model-b"]);
  });

  it("throws ALL_MODELS_BUSY_REPLY when every model is out of quota", async () => {
    const { gemini, models } = client({ "model-a": [quota()], "model-b": [quota()], "model-c": [json({ error: { message: "overloaded" } }, 503)] });
    const error = await gemini.generate("s", "u", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GeminiRuntimeError);
    expect(error).not.toBeInstanceOf(GeminiResponseBlocked);
    expect((error as Error).message).toBe(ALL_MODELS_BUSY_REPLY);
    expect(GeminiClient.ALL_MODELS_BUSY_REPLY).toBe(ALL_MODELS_BUSY_REPLY);
    expect(models()).toEqual(["model-a", "model-b", "model-c"]);

    // All on cooldown now: fails at once without calling Gemini
    const again = client({ "model-a": [answer("a")] });
    await expect(again.gemini.generate("s", "u", {})).rejects.toThrow(ALL_MODELS_BUSY_REPLY);
    expect(again.calls).toHaveLength(0);
  });

  it("reports a blocked answer without trying another model or starting a cooldown", async () => {
    const { gemini, models } = client({ "model-a": [json({ candidates: [{ content: { parts: [] }, finishReason: "SAFETY" }] }), answer("fine")], "model-b": [answer("b")] });

    const error = await gemini.generate("s", "u", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GeminiResponseBlocked);
    expect(error).toBeInstanceOf(GeminiRuntimeError);
    expect((error as GeminiResponseBlocked).reason).toBe("SAFETY");
    expect((error as Error).message).toBe("Gemini declined to answer (SAFETY).");
    expect(models()).toEqual(["model-a"]);

    expect((await gemini.generate("s", "u", {})).model).toBe("model-a");
  });

  it("reports a blocked prompt by its block reason", async () => {
    const { gemini } = client({ "model-a": [json({ promptFeedback: { blockReason: "PROHIBITED_CONTENT" } })] });
    await expect(gemini.generate("s", "u", {})).rejects.toMatchObject({ reason: "PROHIBITED_CONTENT" });
    expect(GEMINI_BLOCKED_REASONS).toEqual(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "IMAGE_SAFETY"]);
  });

  it("flags an answer cut off at the token limit", async () => {
    const { gemini } = client({ "model-a": [answer("partial", "MAX_TOKENS")] });
    expect(await gemini.generate("s", "u", {})).toMatchObject({ text: "partial", truncated: true });
  });

  it("tries the next model, without a cooldown, when thinking used the whole budget", async () => {
    const { gemini, models, calls } = client({ "model-a": [answer("  ", "MAX_TOKENS"), answer("a")], "model-b": [answer("b")] });
    expect((await gemini.generate("s", "u", {})).model).toBe("model-b");
    expect(models()).toEqual(["model-a", "model-b"]);
    calls.length = 0;
    expect((await gemini.generate("s", "u", {})).model).toBe("model-a");
  });

  it("puts a model that answers with nothing on a one-minute cooldown", async () => {
    let now = 0;
    const { gemini, models, calls } = client({ "model-a": [answer("", "STOP"), answer("a")], "model-b": [answer("b")] }, { now: () => now });
    expect((await gemini.generate("s", "u", {})).model).toBe("model-b");
    now += 59_000;
    calls.length = 0;
    await gemini.generate("s", "u", {});
    expect(models()).toEqual(["model-b"]);
    now += 1_000;
    calls.length = 0;
    expect((await gemini.generate("s", "u", {})).model).toBe("model-a");
  });

  it("skips a withdrawn model (404 or 'no longer available') for a day", async () => {
    let now = 0;
    const { gemini, models, calls } = client(
      {
        "model-a": [json({ error: { message: "models/model-a is not found" } }, 404), answer("a")],
        "model-b": [json({ error: { message: "This model is no longer available to new users." } }, 400), answer("b")],
        "model-c": [answer("c")],
      },
      { now: () => now },
    );
    expect((await gemini.generate("s", "u", {})).model).toBe("model-c");
    now += 86_399_000;
    calls.length = 0;
    await gemini.generate("s", "u", {});
    expect(models()).toEqual(["model-c"]);
    now += 1_000;
    calls.length = 0;
    expect((await gemini.generate("s", "u", {})).model).toBe("model-a");
  });

  it("skips a model it cannot reach for 30 seconds", async () => {
    let now = 0;
    const { gemini, models, calls } = client({ "model-a": [new TypeError("fetch failed"), answer("a")], "model-b": [answer("b")] }, { now: () => now });
    expect((await gemini.generate("s", "u", {})).model).toBe("model-b");
    now += 29_000;
    calls.length = 0;
    await gemini.generate("s", "u", {});
    expect(models()).toEqual(["model-b"]);
    now += 1_000;
    calls.length = 0;
    expect((await gemini.generate("s", "u", {})).model).toBe("model-a");
  });

  it("fails at once on any other error (e.g. an invalid API key), with Gemini's message", async () => {
    const { gemini, models } = client({ "model-a": [json({ error: { code: 400, message: "API key not valid. Please pass a valid API key." } }, 400)] });
    const error = await gemini.generate("s", "u", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GeminiRuntimeError);
    expect((error as Error).message).toBe("API key not valid. Please pass a valid API key.");
    expect(models()).toEqual(["model-a"]);
  });

  it("falls back to a generic message when the error has none", async () => {
    const { gemini } = client({ "model-a": [new Response("Bad request", { status: 400 })] });
    await expect(gemini.generate("s", "u", {})).rejects.toThrow("Gemini request failed.");
  });

  it("throws without calling Gemini when no API key is configured", async () => {
    for (const env of [{ GEMINI_MODEL: "model-a" }, { GEMINI_API_KEY: "", GEMINI_MODEL: "model-a" }]) {
      const { gemini, calls } = client({ "model-a": [answer("a")] }, { env });
      const error = await gemini.generate("s", "u", {}).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(GeminiRuntimeError);
      expect((error as Error).message).toBe("Gemini API key is not configured.");
      expect(calls).toHaveLength(0);
    }
  });
});

describe("GeminiClient.generateStructured", () => {
  const schema = { type: "OBJECT", properties: { view: { type: "STRING" } } };

  it("asks for JSON that follows the schema and parses it (fenced or not)", async () => {
    const { gemini, calls } = client({ "model-a": [answer('```json\n{"view": "suitability"}\n```')] });
    expect(await gemini.generateStructured("s", "u", schema)).toStrictEqual({ data: { view: "suitability" }, model: "model-a", fallback_used: false });
    expect(calls[0].body.generationConfig).toStrictEqual({ temperature: 0, maxOutputTokens: 2048, responseMimeType: "application/json", responseSchema: schema });
  });

  it("rejects a cut-off or invalid JSON answer", async () => {
    for (const reply of [answer('{"view": "map"}', "MAX_TOKENS"), answer("not json"), answer("42")]) {
      resetGeminiCooldowns();
      const { gemini } = client({ "model-a": [reply] });
      const error = await gemini.generateStructured("s", "u", schema).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(GeminiRuntimeError);
      expect((error as Error).message).toBe("The AI did not return valid JSON.");
    }
  });
});
