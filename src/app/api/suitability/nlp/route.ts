import { fromNlp } from "@/lib/suitability/controller";
import { staffRoute } from "@/lib/suitability/server";
import { jsonInput } from "@/lib/suitability/validation";

/** POST /api/suitability/nlp (admin, planner): top 5 barangays for a plain-language question, stored. */
export async function POST(request: Request) {
  return staffRoute(async (ctx) => fromNlp(ctx, await jsonInput(request)));
}
