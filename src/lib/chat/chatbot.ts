/**
 * Port of App\Http\Controllers\ChatbotController behind the 'chatbot' rate limiter: POST /api/chatbot.
 * Wires the per-request services (study area, scorer, context, knowledge base, prompt builder,
 * grounder) into the core GeminiChatService.
 */
import { GeminiChatService, ALL_MODELS_BUSY_REPLY } from "@/lib/core/gemini-chat";
import type { GeminiGenerator } from "@/lib/core/gemini-client";
import { RATE_LIMITS, rateLimit, rateLimitKey } from "@/lib/core/rate-limit";
import { ReforestationStudyArea } from "@/lib/core/study-area";
import { SuitabilityScoreService } from "@/lib/core/suitability-score";
import { TerraSpecContextService } from "./context";
import { memoizeChatData, type ChatData } from "./data";
import { ChatResponseGrounder } from "./grounder";
import { KnowledgeBaseService } from "./knowledge-base";
import { ChatPromptBuilder } from "./prompt-builder";
import { validateChatbotRequest } from "./validation";

export type ChatbotDependencies = {
  /** The data source, created only once the request has passed the rate limit and validation. */
  data: () => ChatData | Promise<ChatData>;
  gemini: () => GeminiGenerator;
  knowledge?: KnowledgeBaseService;
};

/** The chat service for one request: a fresh study area and memoised reads. */
export function createChatService(data: ChatData, gemini: GeminiGenerator, knowledge = new KnowledgeBaseService()): GeminiChatService {
  const source = memoizeChatData(data);
  const studyArea = new ReforestationStudyArea(source);
  const scorer = new SuitabilityScoreService(source, studyArea);
  const prompts = new ChatPromptBuilder(new TerraSpecContextService(source, studyArea, scorer), knowledge);
  const grounder = new ChatResponseGrounder(source, scorer, studyArea);

  return new GeminiChatService(gemini, prompts, grounder);
}

/** The request input as Laravel reads it: the JSON body, with query parameters for keys it lacks. */
async function requestInput(request: Request): Promise<unknown> {
  let body: unknown = {};
  try {
    body = JSON.parse(await request.text());
  } catch {
    body = {};
  }

  const query = Object.fromEntries(new URL(request.url).searchParams);
  if (typeof body === "object" && body !== null && !Array.isArray(body)) {
    return { ...query, ...body };
  }

  return Object.keys(query).length > 0 ? query : body;
}

/** Errors in our own code are not the AI being unavailable: they get Laravel's production 500. */
const isProgrammingError = (error: unknown) =>
  error instanceof TypeError || error instanceof ReferenceError || error instanceof RangeError || error instanceof SyntaxError;

export async function handleChatbot(request: Request, dependencies: ChatbotDependencies): Promise<Response> {
  // Laravel's 'chatbot' limiter: 20 per minute per user, else IP. The API routes carry no session, so
  // Laravel always sees a guest here and limits by IP.
  const limited = rateLimit(rateLimitKey(RATE_LIMITS.chatbot, request), RATE_LIMITS.chatbot);
  if (limited) {
    return limited;
  }

  const validation = validateChatbotRequest(await requestInput(request));
  if (!validation.ok) {
    return Response.json({ message: validation.message, errors: validation.errors }, { status: 422 });
  }

  try {
    const service = createChatService(await dependencies.data(), dependencies.gemini(), dependencies.knowledge);

    return Response.json(await service.reply(validation.data.prompt, validation.data.context));
  } catch (error) {
    if (isProgrammingError(error)) {
      // Logged, then Laravel's JSON 500 (`{"message":"Server Error"}`) instead of Next.js's HTML error page
      console.error(error);

      return Response.json({ message: "Server Error" }, { status: 500 });
    }

    // GeminiRuntimeError (out of quota on every model, no API key, Gemini rejected the request) or a
    // database error, which Laravel also catches as a RuntimeException: tell the user plainly
    console.warn("AI assistant unavailable", { error: error instanceof Error ? error.message : String(error) });

    return Response.json({ message: ALL_MODELS_BUSY_REPLY }, { status: 503 });
  }
}
