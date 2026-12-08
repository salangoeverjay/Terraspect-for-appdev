import { readInput, respond } from "@/lib/admin/http";
import { listRestrictions, storeRestriction } from "@/lib/admin/restrictions";
import { requireRole } from "@/lib/server/auth";

/** GET /api/admin/restrictions (admin, planner). */
export async function GET(): Promise<Response> {
  const auth = await requireRole(["admin", "planner"]);
  if (auth instanceof Response) {
    return auth;
  }
  return respond(() => listRestrictions(auth.supabase));
}

/** POST /api/admin/restrictions (admin, planner). */
export async function POST(request: Request): Promise<Response> {
  const auth = await requireRole(["admin", "planner"]);
  if (auth instanceof Response) {
    return auth;
  }
  const input = await readInput(request);
  return respond(() => storeRestriction(auth.supabase, input));
}
