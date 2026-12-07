import { listCriteria, updateAllCriteria } from "@/lib/admin/criteria";
import { readInput, respond } from "@/lib/admin/http";
import { requireRole } from "@/lib/server/auth";

/** GET /api/admin/criteria (admin, planner). */
export async function GET(): Promise<Response> {
  const auth = await requireRole(["admin", "planner"]);
  if (auth instanceof Response) {
    return auth;
  }
  return respond(() => listCriteria(auth.supabase));
}

/** PUT /api/admin/criteria (admin, planner): every criterion's weights at once. */
export async function PUT(request: Request): Promise<Response> {
  const auth = await requireRole(["admin", "planner"]);
  if (auth instanceof Response) {
    return auth;
  }
  const input = await readInput(request);
  return respond(() => updateAllCriteria(auth.supabase, input));
}
