// Optional live check of the whole chatbot against the real Gemini API: runs only when GEMINI_API_KEY
// is set in the environment (the default test run never calls Gemini).
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChatService } from "@/lib/chat/chatbot";
import { GeminiClient } from "@/lib/core/gemini-client";
import { ReforestationStudyArea } from "@/lib/core/study-area";
import { SuitabilityScoreService } from "@/lib/core/suitability-score";
import { seededDatabase } from "../helpers/pglite";
import { sqlChatData } from "./sql-chat-data";

describe.skipIf(!process.env.GEMINI_API_KEY)("Gemini live", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await seededDatabase();
  }, 60_000);

  afterAll(async () => {
    await db?.close();
  });

  it("answers from the TerraSpec data", async () => {
    const data = sqlChatData(db);
    const [top] = await new SuitabilityScoreService(data, new ReforestationStudyArea(data)).calculateAll("commercial");

    const reply = await createChatService(data, new GeminiClient()).reply("Which barangay is best for commercial use, and what is its score?");

    expect(reply.answer).toContain(top.zone.unit_name);
    expect(reply.answer).toContain(String(top.total_pct));
    expect(reply.recommended_zones.map((zone) => zone.unit_name)).toContain(top.zone.unit_name);
  }, 90_000);
});
