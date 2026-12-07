import { index } from "@/lib/suitability/controller";
import { publicRoute } from "@/lib/suitability/server";

/** GET /api/suitability: all zone units with their latest analysis score (Laravel GET /suitability). */
export async function GET() {
  return publicRoute((ctx) => index(ctx));
}
