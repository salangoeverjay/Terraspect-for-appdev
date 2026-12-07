import { ahpCompute } from "@/lib/suitability/controller";
import { staffRoute } from "@/lib/suitability/server";
import { jsonInput } from "@/lib/suitability/validation";

/** POST /api/admin/ahp/compute (admin, planner): weights, λmax, CI and CR of a pairwise matrix; not saved. */
export async function POST(request: Request) {
  return staffRoute(async () => ahpCompute(await jsonInput(request)));
}
