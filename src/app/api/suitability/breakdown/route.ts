import type { NextRequest } from "next/server";
import { breakdown } from "@/lib/suitability/controller";
import { publicRoute } from "@/lib/suitability/server";
import { queryInput } from "@/lib/suitability/validation";

/** GET /api/suitability/breakdown?analysis_type=residential&zone_unit_id=3: how one barangay's score is built. */
export async function GET(request: NextRequest) {
  return publicRoute((ctx) => breakdown(ctx, queryInput(request.nextUrl.searchParams)));
}
