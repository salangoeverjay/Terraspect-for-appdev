/**
 * Port of App\Services\GeminiChatService. TerraSpec AI chat and report narratives: builds the grounded
 * prompt, asks Gemini through the client, and ties the answer back to TerraSpec's own records.
 *
 * The prompt builder (ChatPromptBuilder) and the grounder (ChatResponseGrounder) are Task 6's: they are
 * injected through the ChatPrompts and ChatGrounder interfaces below. Their methods may be sync or async.
 */
import { ALL_MODELS_BUSY_REPLY as CLIENT_ALL_MODELS_BUSY_REPLY, GeminiResponseBlocked, type GeminiGenerator } from "./gemini-client";
import { phpTrim } from "./php";
import type { BreakdownEntry } from "./suitability-score";

export const ALL_MODELS_BUSY_REPLY = CLIENT_ALL_MODELS_BUSY_REPLY;

export const BLOCKED_REPLY =
  "I can't answer that question. Please rephrase it as a question about land use, zoning, hazards, suitability or reforestation in Panabo City.";

export const TRUNCATED_NOTE = "(This answer was cut short. Ask a narrower question for the full details.)";

/** ChatPromptBuilder::NARRATIVE_SYSTEM, the system prompt for report narratives. */
export const NARRATIVE_SYSTEM =
  "You are a professional urban planner writing official land use report narratives for Panabo City, Davao del Norte, Philippines. Write in formal, clear English. No markdown. No asterisks. Plain prose only. Be concise and specific.";

/** ChatPromptBuilder::NARRATIVE_DISCLAIMER, which ChatResponseGrounder::narrative() appends to every narrative. */
export const NARRATIVE_DISCLAIMER =
  "This assessment is for decision-support only and must be verified by the City Planning and Development Office before regulatory use.";

type MaybePromise<T> = T | Promise<T>;

/** What the user sees on screen (selection, zone, suitability), as the chat screen sends it. */
export type ChatScreenContext = Record<string, unknown>;

/** The report data a narrative is written from (report_type, zone, total_pct, criteria_breakdown, hazard, …). */
export type NarrativeContext = Record<string, unknown>;

/** A live suitability chip for a barangay the answer names (ChatResponseGrounder::recommendedZones). */
export type RecommendedZone = {
  zone_unit_id: number;
  unit_name: string;
  unit_type: string;
  total_pct: number;
  suitability_level: string;
  analysis_type: string;
};

/** A barangay, zoning class, mangrove species or hazard named in the question or answer. */
export type ChatEntity = { type: string; value: string };

/** A live AHP-WLC result for one named barangay (ChatResponseGrounder::liveCalculation). */
export type LiveCalculation = {
  zone_unit_id: number;
  zone_name: string;
  zone_type: string;
  analysis_type: string;
  total_pct: number;
  suitability_level: string;
  criteria_breakdown: Record<string, BreakdownEntry>;
};

/** ChatPromptBuilder (Task 6). */
export interface ChatPrompts {
  systemPrompt(question?: string): MaybePromise<string>;
  userPrompt(prompt: string, context?: ChatScreenContext): MaybePromise<string>;
  narrativePrompt(ctx: NarrativeContext): MaybePromise<string>;
}

/** ChatResponseGrounder (Task 6). */
export interface ChatGrounder {
  intent(prompt: string): MaybePromise<string>;
  recommendedZones(answer: string, prompt: string, intent: string): MaybePromise<RecommendedZone[]>;
  entities(prompt: string, answer: string): MaybePromise<ChatEntity[]>;
  liveCalculation(prompt: string): MaybePromise<LiveCalculation | null>;
  narrative(text: string): MaybePromise<string>;
}

/** The chatbot reply body, in Laravel's key order. */
export type ChatReply = {
  answer: string;
  model: string | null;
  fallback_used: boolean;
  truncated: boolean;
  recommended_zones: RecommendedZone[];
  detected_intent: string;
  extracted_entities: ChatEntity[];
  live_calculation: LiveCalculation | null;
};

export class GeminiChatService {
  static readonly ALL_MODELS_BUSY_REPLY = ALL_MODELS_BUSY_REPLY;

  static readonly BLOCKED_REPLY = BLOCKED_REPLY;

  static readonly TRUNCATED_NOTE = TRUNCATED_NOTE;

  constructor(
    private readonly client: GeminiGenerator,
    private readonly prompts: ChatPrompts,
    private readonly grounder: ChatGrounder,
  ) {}

  /**
   * Answers a chat question. A blocked question gets BLOCKED_REPLY; any other Gemini failure is thrown
   * (GeminiRuntimeError, e.g. ALL_MODELS_BUSY_REPLY) for the route to turn into a 503.
   */
  async reply(prompt: string, context: ChatScreenContext = {}): Promise<ChatReply> {
    const intent = await this.grounder.intent(prompt);

    let result;
    try {
      const system = await this.prompts.systemPrompt(prompt);
      const user = await this.prompts.userPrompt(prompt, context);
      // Room for models that think before answering (thinking counts against this ceiling); the visible answer stays short
      result = await this.client.generate(system, user, { temperature: 0.1, topP: 0.9, maxOutputTokens: 4096 });
    } catch (error) {
      if (!(error instanceof GeminiResponseBlocked)) {
        throw error;
      }

      return {
        answer: BLOCKED_REPLY,
        model: null,
        fallback_used: false,
        truncated: false,
        recommended_zones: [],
        detected_intent: intent,
        extracted_entities: [],
        live_calculation: null,
      };
    }

    const answer = phpTrim(result.text);

    return {
      answer: result.truncated ? `${answer}\n\n${TRUNCATED_NOTE}` : answer,
      model: result.model,
      fallback_used: result.fallback_used,
      truncated: result.truncated,
      recommended_zones: await this.grounder.recommendedZones(answer, prompt, intent),
      detected_intent: intent,
      extracted_entities: await this.grounder.entities(prompt, answer),
      live_calculation: await this.grounder.liveCalculation(prompt),
    };
  }

  /** Executive summary for a report, or '' when the AI cannot answer (the report then uses its template text). */
  async generateNarrative(ctx: NarrativeContext): Promise<string> {
    try {
      const result = await this.client.generate(NARRATIVE_SYSTEM, await this.prompts.narrativePrompt(ctx), { temperature: 0.25, maxOutputTokens: 1024 });

      // A cut-off summary would end mid-sentence in an official report
      return result.truncated ? "" : await this.grounder.narrative(result.text);
    } catch {
      return "";
    }
  }
}
