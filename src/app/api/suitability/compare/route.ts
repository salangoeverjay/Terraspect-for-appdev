import type { NextRequest } from "next/server";
import { compare } from "@/lib/suitability/controller";
import { publicRoute } from "@/lib/suitability/server";
import { queryInput } from "@/lib/suitability/validation";

/** GET /api/suitability/compare?analysis_type=residential: AHP/EWM × WLC/TOPSIS on the same data. */
export async function GET(request: NextRequest) {
  return publicRoute((ctx) => compare(ctx, queryInput(request.nextUrl.searchParams)));
}
