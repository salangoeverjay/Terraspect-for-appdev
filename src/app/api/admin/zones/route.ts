import { respond } from "@/lib/admin/http";
import { listZones } from "@/lib/admin/zones";
import { requireRole } from "@/lib/server/auth";

/** GET /api/admin/zones (admin, planner). */
export async function GET(): Promise<Response> {
  const auth = await requireRole(["admin", "planner"]);
  if (auth instanceof Response) {
    return auth;
  }
  return respond(() => listZones(auth.supabase));
}
