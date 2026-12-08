import type { NextRequest } from "next/server";
import { sensitivity } from "@/lib/suitability/controller";
import { publicRoute } from "@/lib/suitability/server";
import { queryInput } from "@/lib/suitability/validation";

/** GET /api/suitability/sensitivity?analysis_type=residential: ±10/20% one-at-a-time weight sensitivity. */
export async function GET(request: NextRequest) {
  return publicRoute((ctx) => sensitivity(ctx, queryInput(request.nextUrl.searchParams)));
}
