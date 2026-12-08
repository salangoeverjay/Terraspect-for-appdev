import { respond } from "@/lib/admin/http";
import { listUsers, storeUser } from "@/lib/admin/users";
import { requireRole } from "@/lib/server/auth";

/** GET /api/admin/users (admin only). */
export async function GET(): Promise<Response> {
  const auth = await requireRole(["admin"]);
  if (auth instanceof Response) {
    return auth;
  }
  return respond(() => listUsers(auth.supabase));
}

/** POST /api/admin/users (admin only): accounts come from sign-up, so this explains how to add one. */
export async function POST(): Promise<Response> {
  const auth = await requireRole(["admin"]);
  if (auth instanceof Response) {
    return auth;
  }
  return storeUser();
}
