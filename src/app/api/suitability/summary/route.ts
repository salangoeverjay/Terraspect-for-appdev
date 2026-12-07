import { summary } from "@/lib/suitability/controller";
import { publicRoute } from "@/lib/suitability/server";

/** GET /api/suitability/summary: every barangay's live result for every land use (map popups, landing page). */
export async function GET() {
  return publicRoute((ctx) => summary(ctx));
}
