import type { NextRequest } from "next/server";
import { rankings } from "@/lib/suitability/controller";
import { publicRoute } from "@/lib/suitability/server";
import { queryInput } from "@/lib/suitability/validation";

/** GET /api/suitability/rankings?analysis_type=commercial: live AHP-WLC ranking of the barangays. */
export async function GET(request: NextRequest) {
  return publicRoute((ctx) => rankings(ctx, queryInput(request.nextUrl.searchParams)));
}
