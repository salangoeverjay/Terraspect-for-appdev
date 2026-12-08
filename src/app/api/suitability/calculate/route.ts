import { calculate } from "@/lib/suitability/controller";
import { staffRoute } from "@/lib/suitability/server";
import { jsonInput } from "@/lib/suitability/validation";

/** POST /api/suitability/calculate (admin, planner): scores one or all barangays and stores the analyses. */
export async function POST(request: Request) {
  return staffRoute(async (ctx) => calculate(ctx, await jsonInput(request)));
}
