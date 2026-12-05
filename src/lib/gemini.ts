/**
 * Minimal Gemini API client (REST, generateContent), modelled on TerraSpec's GeminiClient:
 * try the main model first, then the fallbacks, skipping any that are out of quota, overloaded or withdrawn.
 */

export type ChatTurn = { role: "user" | "model"; text: string };

export type GeminiResult = { text: string; model: string; truncated: boolean };

export const ALL_MODELS_BUSY =
  "The AI assistant has reached its usage limit for now. Please try again later. The map, ranking and proposals still work without it.";

export class GeminiBlockedError extends Error {}

/** Model ids to try, in order, from GEMINI_MODEL and GEMINI_FALLBACK_MODELS. */
export function geminiModels(env: Record<string, string | undefined> = process.env): string[] {
  const main = env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  const fallbacks = (env.GEMINI_FALLBACK_MODELS ?? "gemini-3.5-flash-lite,gemini-3.5-flash")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return [...new Set([main, ...fallbacks])];
}

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
};

const BLOCKED_REASONS = ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"];

/** Joins the answer text, leaving out "thinking" parts. */
export function extractText(body: GeminiResponse): string {
  return (body.candidates?.[0]?.content?.parts ?? [])
    .filter((part) => !part.thought)
    .map((part) => part.text ?? "")
    .join("");
}

/** Sends a conversation to Gemini and returns the first usable answer. */
export async function generateReply(
  system: string,
  turns: ChatTurn[],
  options: { apiKey: string; models: string[]; fetchImpl?: typeof fetch },
): Promise<GeminiResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const contents = turns.map((t) => ({ role: t.role, parts: [{ text: t.text }] }));

  for (const model of options.models) {
    let response: Response;
    try {
      response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": options.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents,
          generationConfig: { temperature: 0.2, maxOutputTokens: 2048 },
        }),
        signal: AbortSignal.timeout(45_000),
      });
    } catch {
      continue; // network error or timeout: try the next model
    }

    const body = (await response.json().catch(() => ({}))) as GeminiResponse;
    if (response.ok) {
      const text = extractText(body);
      const finishReason = body.candidates?.[0]?.finishReason;
      if (text.trim() !== "") {
        return { text, model, truncated: finishReason === "MAX_TOKENS" };
      }
      if (body.promptFeedback?.blockReason || (finishReason && BLOCKED_REASONS.includes(finishReason))) {
        throw new GeminiBlockedError(body.promptFeedback?.blockReason ?? finishReason);
      }
      continue; // empty answer (e.g. thinking used the whole budget): try the next model
    }

    // Out of quota, overloaded or withdrawn: another model may still answer.
    if ([404, 429, 500, 503].includes(response.status)) {
      continue;
    }
    // Anything else (such as an invalid key) fails the same way on every model.
    throw new Error(body.error?.message ?? `Gemini request failed (${response.status}).`);
  }

  throw new Error(ALL_MODELS_BUSY);
}
