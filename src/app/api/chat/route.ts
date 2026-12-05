import { NextResponse, type NextRequest } from "next/server";
import { buildSystemPrompt, toGeminiTurns, validateMessages, type ChatContext } from "@/lib/chat";
import { getBarangays, getRanking } from "@/lib/data";
import { GeminiBlockedError, generateReply, geminiModels } from "@/lib/gemini";
import { LAND_USES } from "@/lib/land-uses";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;

/** Loads the TerraSpec data the assistant may answer from (current weights included). */
async function loadContext(): Promise<ChatContext> {
  const [barangays, ...rankings] = await Promise.all([getBarangays(), ...LAND_USES.map((use) => getRanking(use))]);
  const context: ChatContext = { barangays, rankings: {}, weights: {} };

  LAND_USES.forEach((use, index) => {
    const ranking = rankings[index];
    context.rankings[use] = ranking.map((r) => ({
      rank: r.rank,
      name: r.barangay.name,
      percent: r.percent,
      level: r.level,
      excluded: r.excluded,
      usableAreaHa: r.usableAreaHa,
    }));
    context.weights[use] = (ranking[0]?.breakdown ?? []).map((b) => ({ name: b.name, weight: b.weight }));
  });

  return context;
}

/** TerraSpec AI: answers a signed-in user's question from TerraSpec data through Gemini. */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to use TerraSpec AI." }, { status: 401 });
  }

  const apiKey = process.env.GEMINI_API_KEY ?? "";
  if (apiKey === "") {
    return NextResponse.json({ error: "TerraSpec AI is not set up yet: the Gemini API key is missing." }, { status: 503 });
  }

  const body = await request.json().catch(() => null);
  const messages = validateMessages(body?.messages);
  if (typeof messages === "string") {
    return NextResponse.json({ error: messages }, { status: 422 });
  }

  try {
    const context = await loadContext();
    const result = await generateReply(buildSystemPrompt(context), toGeminiTurns(messages), { apiKey, models: geminiModels() });
    return NextResponse.json({
      reply: result.truncated ? `${result.text}\n\n(The answer was cut short. Ask a narrower question for the rest.)` : result.text,
      model: result.model,
    });
  } catch (error) {
    if (error instanceof GeminiBlockedError) {
      return NextResponse.json({ error: "TerraSpec AI can't answer that question. Try asking it another way." }, { status: 422 });
    }
    const message = error instanceof Error ? error.message : "TerraSpec AI is unavailable right now.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
