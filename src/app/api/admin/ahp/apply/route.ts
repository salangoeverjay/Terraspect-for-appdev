import { ahpApply } from "@/lib/suitability/controller";
import { staffRoute } from "@/lib/suitability/server";
import { jsonInput } from "@/lib/suitability/validation";

/** POST /api/admin/ahp/apply (admin, planner): saves the matrix's weights to a land use when CR < 10%. */
export async function POST(request: Request) {
  return staffRoute(async (ctx) => ahpApply(ctx, await jsonInput(request)));
}
