import { numericRouteId, readInput, respond, routeNotFound } from "@/lib/admin/http";
import { deleteRestriction, updateRestriction } from "@/lib/admin/restrictions";
import { requireRole } from "@/lib/server/auth";

type Context = { params: Promise<{ id: string }> };

/** PUT /api/admin/restrictions/{id} (admin, planner). */
export async function PUT(request: Request, context: Context): Promise<Response> {
  const id = numericRouteId((await context.params).id);
  if (id === null) {
    return routeNotFound(request);
  }
  const auth = await requireRole(["admin", "planner"]);
  if (auth instanceof Response) {
    return auth;
  }
  const input = await readInput(request);
  return respond(() => updateRestriction(auth.supabase, id, input));
}

/** DELETE /api/admin/restrictions/{id} (admin, planner). */
export async function DELETE(request: Request, context: Context): Promise<Response> {
  const id = numericRouteId((await context.params).id);
  if (id === null) {
    return routeNotFound(request);
  }
  const auth = await requireRole(["admin", "planner"]);
  if (auth instanceof Response) {
    return auth;
  }
  return respond(() => deleteRestriction(auth.supabase, id));
}
