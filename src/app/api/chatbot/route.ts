import { createSupabaseChatData } from "@/lib/chat/data";
import { handleChatbot } from "@/lib/chat/chatbot";
import { GeminiClient } from "@/lib/core/gemini-client";
import { createClient } from "@/lib/supabase/server";

/** POST /api/chatbot: TerraSpec AI (Laravel's ChatbotController, public, 'chatbot' rate limit). */
export async function POST(request: Request) {
  return handleChatbot(request, {
    data: async () => createSupabaseChatData(await createClient()),
    gemini: () => new GeminiClient(),
  });
}
