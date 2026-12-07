import { describe, expect, it } from "vitest";
import { ALL_MODELS_BUSY_REPLY, GeminiResponseBlocked, GeminiRuntimeError, type GeminiGenerator, type GeminiResult } from "@/lib/core/gemini-client";
import {
  BLOCKED_REPLY,
  GeminiChatService,
  NARRATIVE_SYSTEM,
  TRUNCATED_NOTE,
  type ChatGrounder,
  type ChatPrompts,
  type LiveCalculation,
} from "@/lib/core/gemini-chat";

type GenerateCall = { system: string; user: string; config: Record<string, unknown> };

function fakeClient(outcome: GeminiResult | Error) {
  const calls: GenerateCall[] = [];
  const client: GeminiGenerator = {
    async generate(system, user, config) {
      calls.push({ system, user, config });
      if (outcome instanceof Error) {
        throw outcome;
      }
      return outcome;
    },
  };
  return { client, calls };
}

const LIVE: LiveCalculation = {
  zone_unit_id: 4,
  zone_name: "J.P. Laurel",
  zone_type: "Urban",
  analysis_type: "commercial",
  total_pct: 46.8,
  suitability_level: "Low Suitability",
  criteria_breakdown: { "Flood Risk": { score: 0.4736, weight: 0.25, weighted: 0.1184 } },
};

function fakes() {
  const log: string[] = [];
  const prompts: ChatPrompts = {
    systemPrompt: (question = "") => {
      log.push(`systemPrompt(${question})`);
      return `SYSTEM for ${question}`;
    },
    userPrompt: async (prompt, context = {}) => {
      log.push(`userPrompt(${prompt}, ${JSON.stringify(context)})`);
      return `USER ${prompt}`;
    },
    narrativePrompt: (ctx) => {
      log.push(`narrativePrompt(${JSON.stringify(ctx)})`);
      return "NARRATIVE PROMPT";
    },
  };
  const grounder: ChatGrounder = {
    intent: (prompt) => {
      log.push(`intent(${prompt})`);
      return "commercial_suitability";
    },
    recommendedZones: async (answer, prompt, intent) => {
      log.push(`recommendedZones(${answer}|${prompt}|${intent})`);
      return [{ zone_unit_id: 4, unit_name: "J.P. Laurel", unit_type: "Urban", total_pct: 46.8, suitability_level: "Low Suitability", analysis_type: "commercial" }];
    },
    entities: (prompt, answer) => {
      log.push(`entities(${prompt}|${answer})`);
      return [{ type: "barangay", value: "J.P. Laurel" }];
    },
    liveCalculation: async (prompt) => {
      log.push(`liveCalculation(${prompt})`);
      return LIVE;
    },
    narrative: (text) => {
      log.push(`narrative(${text})`);
      return `${text.trim()} [disclaimer]`;
    },
  };
  return { prompts, grounder, log };
}

describe("GeminiChatService.reply", () => {
  it("asks Gemini with the grounded prompts and ties the answer to TerraSpec's records", async () => {
    const { client, calls } = fakeClient({ text: "  J.P. Laurel scores 46.8%.\n", model: "model-b", fallback_used: true, truncated: false });
    const { prompts, grounder, log } = fakes();
    const service = new GeminiChatService(client, prompts, grounder);

    const reply = await service.reply("Where to build a store?", { selection: "J.P. Laurel" });

    expect(calls).toStrictEqual([
      { system: "SYSTEM for Where to build a store?", user: "USER Where to build a store?", config: { temperature: 0.1, topP: 0.9, maxOutputTokens: 4096 } },
    ]);
    expect(reply).toStrictEqual({
      answer: "J.P. Laurel scores 46.8%.",
      model: "model-b",
      fallback_used: true,
      truncated: false,
      recommended_zones: [{ zone_unit_id: 4, unit_name: "J.P. Laurel", unit_type: "Urban", total_pct: 46.8, suitability_level: "Low Suitability", analysis_type: "commercial" }],
      detected_intent: "commercial_suitability",
      extracted_entities: [{ type: "barangay", value: "J.P. Laurel" }],
      live_calculation: LIVE,
    });
    expect(Object.keys(reply)).toEqual(["answer", "model", "fallback_used", "truncated", "recommended_zones", "detected_intent", "extracted_entities", "live_calculation"]);
    expect(log).toEqual([
      "intent(Where to build a store?)",
      "systemPrompt(Where to build a store?)",
      'userPrompt(Where to build a store?, {"selection":"J.P. Laurel"})',
      "recommendedZones(J.P. Laurel scores 46.8%.|Where to build a store?|commercial_suitability)",
      "entities(Where to build a store?|J.P. Laurel scores 46.8%.)",
      "liveCalculation(Where to build a store?)",
    ]);
  });

  it("passes an empty screen context by default", async () => {
    const { client } = fakeClient({ text: "ok", model: "m", fallback_used: false, truncated: false });
    const { prompts, grounder, log } = fakes();
    await new GeminiChatService(client, prompts, grounder).reply("Hi");
    expect(log).toContain("userPrompt(Hi, {})");
  });

  it("appends the truncated note to a cut-off answer (grounding uses the answer without it)", async () => {
    const { client } = fakeClient({ text: "Partial answer ", model: "m", fallback_used: false, truncated: true });
    const { prompts, grounder, log } = fakes();
    const reply = await new GeminiChatService(client, prompts, grounder).reply("Q");

    expect(reply.answer).toBe(`Partial answer\n\n${TRUNCATED_NOTE}`);
    expect(reply.truncated).toBe(true);
    expect(TRUNCATED_NOTE).toBe("(This answer was cut short. Ask a narrower question for the full details.)");
    expect(log).toContain("recommendedZones(Partial answer|Q|commercial_suitability)");
  });

  it("answers BLOCKED_REPLY when Gemini declines the question", async () => {
    const { client } = fakeClient(new GeminiResponseBlocked("SAFETY"));
    const { prompts, grounder, log } = fakes();
    const reply = await new GeminiChatService(client, prompts, grounder).reply("Q");

    expect(reply).toStrictEqual({
      answer: BLOCKED_REPLY,
      model: null,
      fallback_used: false,
      truncated: false,
      recommended_zones: [],
      detected_intent: "commercial_suitability",
      extracted_entities: [],
      live_calculation: null,
    });
    expect(BLOCKED_REPLY).toBe(
      "I can't answer that question. Please rephrase it as a question about land use, zoning, hazards, suitability or reforestation in Panabo City.",
    );
    expect(log.some((line) => line.startsWith("recommendedZones"))).toBe(false);
  });

  it("lets other Gemini failures through (the route answers 503 with ALL_MODELS_BUSY_REPLY)", async () => {
    const { client } = fakeClient(new GeminiRuntimeError(ALL_MODELS_BUSY_REPLY));
    const { prompts, grounder } = fakes();
    await expect(new GeminiChatService(client, prompts, grounder).reply("Q")).rejects.toThrow(ALL_MODELS_BUSY_REPLY);
    expect(GeminiChatService.ALL_MODELS_BUSY_REPLY).toBe(ALL_MODELS_BUSY_REPLY);
    expect(GeminiChatService.BLOCKED_REPLY).toBe(BLOCKED_REPLY);
    expect(GeminiChatService.TRUNCATED_NOTE).toBe(TRUNCATED_NOTE);
  });
});

describe("GeminiChatService.generateNarrative", () => {
  it("returns the grounded narrative of Gemini's summary", async () => {
    const { client, calls } = fakeClient({ text: "The barangay is suitable.", model: "m", fallback_used: false, truncated: false });
    const { prompts, grounder } = fakes();
    const narrative = await new GeminiChatService(client, prompts, grounder).generateNarrative({ report_type: "Suitability Summary" });

    expect(narrative).toBe("The barangay is suitable. [disclaimer]");
    expect(calls).toStrictEqual([{ system: NARRATIVE_SYSTEM, user: "NARRATIVE PROMPT", config: { temperature: 0.25, maxOutputTokens: 1024 } }]);
    expect(NARRATIVE_SYSTEM).toBe(
      "You are a professional urban planner writing official land use report narratives for Panabo City, Davao del Norte, Philippines. Write in formal, clear English. No markdown. No asterisks. Plain prose only. Be concise and specific.",
    );
  });

  it("returns '' for a cut-off summary", async () => {
    const { client } = fakeClient({ text: "The barangay is", model: "m", fallback_used: false, truncated: true });
    const { prompts, grounder } = fakes();
    expect(await new GeminiChatService(client, prompts, grounder).generateNarrative({})).toBe("");
  });

  it("returns '' when the AI cannot answer, for any reason", async () => {
    for (const error of [new GeminiRuntimeError(ALL_MODELS_BUSY_REPLY), new GeminiResponseBlocked("SAFETY"), new TypeError("boom")]) {
      const { client } = fakeClient(error);
      const { prompts, grounder } = fakes();
      expect(await new GeminiChatService(client, prompts, grounder).generateNarrative({})).toBe("");
    }

    const { client } = fakeClient({ text: "x", model: "m", fallback_used: false, truncated: false });
    const { prompts, grounder } = fakes();
    prompts.narrativePrompt = () => {
      throw new Error("no data");
    };
    expect(await new GeminiChatService(client, prompts, grounder).generateNarrative({})).toBe("");
  });
});
