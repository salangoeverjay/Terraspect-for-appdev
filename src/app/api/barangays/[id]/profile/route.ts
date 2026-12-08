import { barangayProfile } from "@/lib/places/barangays";
import { laravelPathOf } from "@/lib/places/result";
import { handle, placesSource } from "@/lib/places/server";

/** GET /api/barangays/[id]/profile (Laravel GET /barangays/{id}/profile): zoning, hazards and suitability of one barangay. Public. */
export async function GET(request: Request, ctx: RouteContext<"/api/barangays/[id]/profile">) {
  const { id } = await ctx.params;

  return handle(async () => barangayProfile(await placesSource(), id, laravelPathOf(request.url)));
}
