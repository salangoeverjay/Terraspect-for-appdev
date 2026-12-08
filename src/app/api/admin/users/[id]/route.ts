import { isUuid, readInput, respond, routeNotFound } from "@/lib/admin/http";
import { deleteUser, updateUser } from "@/lib/admin/users";
import { requireRole } from "@/lib/server/auth";

type Context = { params: Promise<{ id: string }> };

/** PUT /api/admin/users/{id} (admin only): name and role. */
export async function PUT(request: Request, context: Context): Promise<Response> {
  const { id } = await context.params;
  if (!isUuid(id)) {
    return routeNotFound(request);
  }
  const auth = await requireRole(["admin"]);
  if (auth instanceof Response) {
    return auth;
  }
  const input = await readInput(request);
  return respond(() => updateUser(auth.supabase, auth.user.id, id.toLowerCase(), input));
}

/** DELETE /api/admin/users/{id} (admin only). */
export async function DELETE(request: Request, context: Context): Promise<Response> {
  const { id } = await context.params;
  if (!isUuid(id)) {
    return routeNotFound(request);
  }
  const auth = await requireRole(["admin"]);
  if (auth instanceof Response) {
    return auth;
  }
  return respond(() => deleteUser(auth.supabase, auth.user.id, id.toLowerCase()));
}
