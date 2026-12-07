import { numericRouteId, readInput, respond, routeNotFound } from "@/lib/admin/http";
import { updateZone } from "@/lib/admin/zones";
import { requireRole } from "@/lib/server/auth";

/** PUT /api/admin/zones/{id} (admin, planner). */
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const id = numericRouteId((await context.params).id);
  if (id === null) {
    return routeNotFound(request);
  }
  const auth = await requireRole(["admin", "planner"]);
  if (auth instanceof Response) {
    return auth;
  }
  const input = await readInput(request);
  return respond(() => updateZone(auth.supabase, id, input));
}
