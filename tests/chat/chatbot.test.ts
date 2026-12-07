// POST /api/chatbot (ChatbotController + ChatbotRequest + the 'chatbot' limiter), with a fake Gemini
// fetch and the seeded PGlite database. Ports laravel/tests/Feature/ChatbotTest.php and
// ChatbotBuildingKnowledgeTest.php.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { handleChatbot, type ChatbotDependencies } from "@/lib/chat/chatbot";
import { OFF_TOPIC_REPLY } from "@/lib/chat/prompt-builder";
import { ALL_MODELS_BUSY_REPLY, BLOCKED_REPLY, TRUNCATED_NOTE } from "@/lib/core/gemini-chat";
import { GeminiClient, resetGeminiCooldowns } from "@/lib/core/gemini-client";
import { resetRateLimits } from "@/lib/core/rate-limit";
import { ReforestationStudyArea } from "@/lib/core/study-area";
import { SuitabilityScoreService } from "@/lib/core/suitability-score";
import { seededDatabase } from "../helpers/pglite";
import { sqlChatData } from "./sql-chat-data";

type Call = { url: string; headers: Record<string, string>; model: string; body: Record<string, unknown> };
type Reply = Response | ((call: Call) => Response);

const ENV = { GEMINI_API_KEY: "test-api-key", GEMINI_MODEL: "gemini-2.5-flash", GEMINI_FALLBACK_MODELS: "gemini-3.5-flash,gemma-4-31b-it" };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const answer = (text: string, finishReason = "STOP") => json({ candidates: [{ content: { parts: [{ text }] }, finishReason }] });
const quota = () =>
  json(
    {
      error: {
        code: 429,
        message: "You exceeded your current quota.",
        details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "3600s" }],
      },
    },
    429,
  );

let db: PGlite;
let calls: Call[];

beforeAll(async () => {
  db = await seededDatabase();
}, 60_000);

afterAll(async () => {
  await db.close();
});

beforeEach(() => {
  resetGeminiCooldowns();
  resetRateLimits();
});

/** Dependencies answering each model from `replies` ("*" for any model). */
function dependencies(replies: Record<string, Reply>, env: Record<string, string | undefined> = ENV): ChatbotDependencies {
  calls = [];
  const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const model = /models\/([^:]+):generateContent/.exec(url)?.[1] ?? "";
    const call = { url, headers: init.headers as Record<string, string>, model, body: JSON.parse(String(init.body)) };
    calls.push(call);
    const reply = replies[model] ?? replies["*"] ?? json({ error: { message: `unexpected model ${model}` } }, 400);
    return typeof reply === "function" ? reply(call) : reply.clone();
  }) as typeof fetch;

  return { data: () => sqlChatData(db), gemini: () => new GeminiClient({ fetch: fetchImpl, env }) };
}

function post(body: unknown, ip = "203.0.113.7"): Request {
  return new Request("http://localhost/api/chatbot", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "x-forwarded-for": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const systemText = (call: Call) => (call.body.systemInstruction as { parts: Array<{ text: string }> }).parts[0].text;
const userText = (call: Call) => (call.body.contents as Array<{ parts: Array<{ text: string }> }>)[0].parts[0].text;

describe("POST /api/chatbot answers", () => {
  it("returns a Gemini response for chatbot prompts, in Laravel's key order", async () => {
    const response = await handleChatbot(
      post({
        prompt: "What should I check for residential development?",
        context: { selection: "Parcel ID 12045-A", suitability: 82, weights: { flood: 0.1, road: 0.2 } },
      }),
      dependencies({ "gemini-2.5-flash": answer("*Analyze* flood risk before approving residential use.") }),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      answer: "*Analyze* flood risk before approving residential use.",
      model: "gemini-2.5-flash",
      fallback_used: false,
      truncated: false,
      recommended_zones: [],
      detected_intent: "residential_suitability",
      extracted_entities: [{ type: "hazard", value: "Flood" }],
      live_calculation: null,
    });
    expect(Object.keys(body)).toEqual(["answer", "model", "fallback_used", "truncated", "recommended_zones", "detected_intent", "extracted_entities", "live_calculation"]);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("gemini-2.5-flash:generateContent");
    expect(userText(calls[0])).toBe(
      "User question: What should I check for residential development?\n" +
        "User is currently viewing barangay: Parcel ID 12045-A — suitability score on screen: 82%\n" +
        "If the user says 'this', 'here', 'this area', or 'this barangay', they mean Parcel ID 12045-A.",
    );
  });

  it("restricts the assistant to ordinance, CLUP and TerraSpec data", async () => {
    const response = await handleChatbot(post({ prompt: "Write me a poem about Manila" }), dependencies({ "*": answer("ok") }));

    expect(response.status).toBe(200);
    const system = systemText(calls[0]);
    expect(system).toContain(OFF_TOPIC_REPLY);
    expect(system).toContain("Use ONLY the information between the SOURCES markers");
    expect(system).toContain("Urbanizable land = total land area");
    expect(system).toContain("Zoning Ordinance text is NOT loaded yet");
    expect((calls[0].body.generationConfig as { temperature: number }).temperature).toBeLessThanOrEqual(0.1);
    expect(userText(calls[0])).toBe("User question: Write me a poem about Manila");
  });

  it("gives the assistant the TerraSpec data and the knowledge base", async () => {
    await handleChatbot(post({ prompt: "Where should I build a house?" }), dependencies({ "*": answer("ok") }));
    const system = systemText(calls[0]);

    expect(system).toContain("=== REFERENCE: terraspec-user-guide.md ===");
    expect(system).toContain("=== REFERENCE: building-permits-national.md ===");
    expect(system).toContain("Locational Clearance");
    expect(system).toContain("BUILDING AND LOCATION QUESTIONS");
    expect(system).toContain("still give TerraSpec's provisional allowed-use values");
    expect(system).toContain("CURRENT AHP CRITERIA WEIGHTS");
    expect(system).toContain("houses, subdivisions and apartments: residential");
    expect(system).toContain("Residential: principal in General Residential, Residential-1");
    expect(system).toContain(
      "excluded for residential: Production Agricultural / SAFDZ, Forest Reserve, Mangrove, Quarry, Buffer / Greenbelt, very high flood land, high landslide land",
    );
    expect(system).toContain("LAND IN EACH USE'S PRINCIPAL ZONES");
    expect(system).toContain("=== COMMERCIAL SUITABILITY (avg: ");
    expect(system).toContain("=== REFORESTATION SUITABILITY (avg: ");
    expect(system.indexOf("=== SOURCES ===")).toBeLessThan(system.indexOf("=== TERRASPEC DATA ==="));
    expect(system.endsWith("=== END OF SOURCES ===")).toBe(true);
  });

  it("grounds the chips, entities and live calculation in TerraSpec's own scores", async () => {
    const response = await handleChatbot(
      post({ prompt: "Calculate the suitability score of Gredu for a grocery store" }),
      dependencies({ "*": answer("**Gredu** and **Cagangohan** suit a store; avoid flood-prone Dapcoville.") }),
    );
    const body = await response.json();

    const source = sqlChatData(db);
    const scorer = new SuitabilityScoreService(source, new ReforestationStudyArea(source));
    const ranked = await scorer.calculateAll("commercial");
    const chip = (name: string) => {
      const r = ranked.find((row) => row.zone.unit_name === name)!;
      return { zone_unit_id: r.zone.zone_unit_id, unit_name: name, unit_type: r.zone.unit_type, total_pct: r.total_pct, suitability_level: r.suitability_level, analysis_type: "commercial" };
    };
    const expectedChips = ["Gredu", "Cagangohan"].map(chip).sort((a, b) => ranked.findIndex((r) => r.zone.unit_name === a.unit_name) - ranked.findIndex((r) => r.zone.unit_name === b.unit_name));
    const gredu = ranked.find((row) => row.zone.unit_name === "Gredu")!;

    expect(body.detected_intent).toBe("commercial_suitability");
    expect(body.recommended_zones).toEqual(expectedChips);
    expect(body.extracted_entities).toEqual([
      { type: "barangay", value: "Cagangohan" },
      { type: "barangay", value: "Gredu" },
      { type: "hazard", value: "Flood" },
    ]);
    expect(body.live_calculation).toEqual({
      zone_unit_id: gredu.zone.zone_unit_id,
      zone_name: "Gredu",
      zone_type: gredu.zone.unit_type,
      analysis_type: "commercial",
      total_pct: gredu.total_pct,
      suitability_level: gredu.suitability_level,
      criteria_breakdown: gredu.criteria_breakdown,
    });
  });

  it("does not attach suitability chips to zoning or hazard answers", async () => {
    const response = await handleChatbot(
      post({ prompt: "Agricultural land in very high flood areas in Dapco" }),
      dependencies({ "*": answer("In Dapco, 43.3 ha of Production Agricultural land is in very high flood areas.") }),
    );
    const body = await response.json();

    expect(body.detected_intent).toBe("environmental_assessment");
    expect(body.recommended_zones).toEqual([]);
    expect(body.extracted_entities).toEqual([
      { type: "barangay", value: "Dapco" },
      { type: "zone", value: "Production Agricultural / SAFDZ" },
      { type: "hazard", value: "Flood" },
    ]);
  });

  it("flags an answer that Gemini cut off at the output limit", async () => {
    const response = await handleChatbot(post({ prompt: "Describe every barangay of Panabo" }), dependencies({ "*": answer("Panabo has 40 barangays and", "MAX_TOKENS") }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.truncated).toBe(true);
    expect(body.answer).toBe(`Panabo has 40 barangays and\n\n${TRUNCATED_NOTE}`);
  });

  it("answers a blocked prompt plainly without trying other models", async () => {
    const response = await handleChatbot(
      post({ prompt: "Something the safety filter blocks" }),
      dependencies({ "*": json({ promptFeedback: { blockReason: "SAFETY" } }) }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      answer: BLOCKED_REPLY,
      model: null,
      fallback_used: false,
      truncated: false,
      recommended_zones: [],
      detected_intent: "commercial_suitability",
      extracted_entities: [],
      live_calculation: null,
    });
    expect(calls).toHaveLength(1);
  });

  it("switches to the next model when the main model is out of quota", async () => {
    const response = await handleChatbot(
      post({ prompt: "What is the total land area of Panabo?" }),
      dependencies({ "gemini-2.5-flash": quota(), "gemini-3.5-flash": answer("Total land area is 25,123 ha.") }),
    );

    expect(await response.json()).toMatchObject({ answer: "Total land area is 25,123 ha.", model: "gemini-3.5-flash", fallback_used: true });
  });

  it("sends the system prompt inside the question for Gemma models", async () => {
    const busy = json({ error: { message: "This model is currently experiencing high demand." } }, 503);
    const response = await handleChatbot(
      post({ prompt: "Which barangays are minor growth centers?" }),
      dependencies({ "gemini-2.5-flash": busy, "gemini-3.5-flash": busy, "gemma-4-31b-it": answer("ok from gemma") }),
    );

    expect(await response.json()).toMatchObject({ model: "gemma-4-31b-it", fallback_used: true });
    const gemma = calls.find((call) => call.model === "gemma-4-31b-it")!;
    expect(gemma.body.systemInstruction).toBeUndefined();
    expect(userText(gemma)).toContain("You are TerraSpec AI");
  });

  it("sends the API key in a header, never in the URL", async () => {
    await handleChatbot(post({ prompt: "What is the total land area of Panabo?" }), dependencies({ "*": answer("ok") }));

    expect(calls[0].headers["x-goog-api-key"]).toBe("test-api-key");
    expect(calls[0].url).not.toContain("test-api-key");
  });
});

describe("POST /api/chatbot when the AI is unavailable", () => {
  it("returns a friendly message when every model is out of quota", async () => {
    const response = await handleChatbot(post({ prompt: "What is the population of Panabo?" }), dependencies({ "*": quota() }));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ message: ALL_MODELS_BUSY_REPLY });
  });

  it("does not try other models when the API key is invalid", async () => {
    const response = await handleChatbot(
      post({ prompt: "What is the population of Panabo?" }),
      dependencies({ "*": json({ error: { code: 400, message: "API key not valid." } }, 400) }),
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ message: ALL_MODELS_BUSY_REPLY });
    expect(calls).toHaveLength(1);
  });

  it("gives the same reply when no API key is configured, without calling Gemini", async () => {
    const response = await handleChatbot(post({ prompt: "What is the population of Panabo?" }), dependencies({ "*": answer("ok") }, { GEMINI_MODEL: "gemini-2.5-flash" }));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ message: ALL_MODELS_BUSY_REPLY });
    expect(calls).toHaveLength(0);
  });

  it("gives the same reply when the database cannot be read", async () => {
    const failing: ChatbotDependencies = {
      ...dependencies({ "*": answer("ok") }),
      data: () => ({ ...sqlChatData(db), zonesWithRelations: () => Promise.reject(new Error("connection refused")) }),
    };
    const response = await handleChatbot(post({ prompt: "What is the population of Panabo?" }), failing);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ message: ALL_MODELS_BUSY_REPLY });
  });

  it("answers a bug in our own code with Laravel's JSON 500 and logs it, not Next's HTML error page", async () => {
    const failing: ChatbotDependencies = {
      ...dependencies({ "*": answer("ok") }),
      data: () => ({ ...sqlChatData(db), zonesWithRelations: () => Promise.reject(new TypeError("x is undefined")) }),
    };
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await handleChatbot(post({ prompt: "What is the population of Panabo?" }), failing);

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ message: "Server Error" });
      expect(logged).toHaveBeenCalledWith(expect.any(TypeError));
    } finally {
      logged.mockRestore();
    }
  });
});

describe("POST /api/chatbot validation (ChatbotRequest)", () => {
  async function invalid(body: unknown) {
    const response = await handleChatbot(post(body), dependencies({ "*": answer("ok") }));
    expect(response.status).toBe(422);
    expect(calls).toHaveLength(0);
    return response.json();
  }

  it("requires a prompt", async () => {
    expect(await invalid({})).toEqual({ message: "The prompt field is required.", errors: { prompt: ["The prompt field is required."] } });
    expect(await invalid({ prompt: "   " })).toEqual({ message: "The prompt field is required.", errors: { prompt: ["The prompt field is required."] } });
    expect(await invalid("not json")).toEqual({ message: "The prompt field is required.", errors: { prompt: ["The prompt field is required."] } });
  });

  it("checks the prompt's type and length", async () => {
    expect(await invalid({ prompt: 12 })).toEqual({ message: "The prompt field must be a string.", errors: { prompt: ["The prompt field must be a string."] } });
    expect(await invalid({ prompt: "x".repeat(2001) })).toEqual({
      message: "The prompt field must not be greater than 2000 characters.",
      errors: { prompt: ["The prompt field must not be greater than 2000 characters."] },
    });
  });

  it("checks the screen context, field by field, and summarises the errors", async () => {
    expect(
      await invalid({
        prompt: "Where can I build a mall?",
        context: { selection: 5, zone: "z".repeat(101), suitability: 120, weights: { flood_risk: "high", slope: 2 } },
      }),
    ).toEqual({
      message: "The context.selection field must be a string. (and 5 more errors)",
      errors: {
        "context.selection": ["The context.selection field must be a string."],
        "context.zone": ["The context.zone field must not be greater than 100 characters."],
        "context.suitability": ["The context.suitability field must be between 0 and 100."],
        "context.weights.flood_risk": ["The context.weights.flood_risk field must be a number.", "The context.weights.flood_risk field must be between 0 and 1."],
        "context.weights.slope": ["The context.weights.slope field must be between 0 and 1."],
      },
    });
    expect(await invalid({ prompt: "Hi", context: "Gredu" })).toEqual({ message: "The context field must be an array.", errors: { context: ["The context field must be an array."] } });
    expect(await invalid({ prompt: "Hi", context: { selection: "", weights: [0.5, "x"] } })).toEqual({
      message: "The context.selection field must be a string. (and 1 more error)",
      errors: {
        "context.selection": ["The context.selection field must be a string."],
        "context.weights.1": ["The context.weights.1 field must be a number."],
      },
    });
  });

  it("accepts what the chat screen sends, including an empty zone", async () => {
    const response = await handleChatbot(
      post({ prompt: "  What is allowed here?  ", context: { selection: "Gredu", suitability: "74.4", zone: null } }),
      dependencies({ "*": answer("ok") }),
    );

    expect(response.status).toBe(200);
    expect(userText(calls[0])).toBe(
      "User question: What is allowed here?\nUser is currently viewing barangay: Gredu — suitability score on screen: 74.4%\n" +
        "If the user says 'this', 'here', 'this area', or 'this barangay', they mean Gredu.",
    );
  });
});

describe("POST /api/chatbot rate limit", () => {
  it("allows 20 questions a minute per client, then answers with the chatbot's own message", async () => {
    const deps = dependencies({ "*": answer("ok") });
    for (let i = 0; i < 20; i++) {
      // Invalid requests count too: Laravel's throttle runs before validation
      expect((await handleChatbot(post(i % 2 === 0 ? {} : { prompt: "Hi" }), deps)).status).not.toBe(429);
    }

    const limited = await handleChatbot(post({ prompt: "Hi" }), deps);
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ message: "You are sending questions too quickly. Please wait a minute and try again." });
    expect(limited.headers.get("Retry-After")).not.toBeNull();

    // Another client has its own counter
    expect((await handleChatbot(post({ prompt: "Hi" }, "198.51.100.1"), deps)).status).toBe(200);
  });
});
