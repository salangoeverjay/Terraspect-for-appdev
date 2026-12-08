import { numericRouteId, readInput, respond, routeNotFound } from "@/lib/admin/http";
import { deleteSpecies, updateSpecies } from "@/lib/admin/species";
import { requireRole } from "@/lib/server/auth";

type Context = { params: Promise<{ id: string }> };

/** PUT /api/admin/species/{id} (admin, planner). */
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
  return respond(() => updateSpecies(auth.supabase, id, input));
}

/** DELETE /api/admin/species/{id} (admin, planner). */
export async function DELETE(request: Request, context: Context): Promise<Response> {
  const id = numericRouteId((await context.params).id);
  if (id === null) {
    return routeNotFound(request);
  }
  const auth = await requireRole(["admin", "planner"]);
  if (auth instanceof Response) {
    return auth;
  }
  return respond(() => deleteSpecies(auth.supabase, id));
}
