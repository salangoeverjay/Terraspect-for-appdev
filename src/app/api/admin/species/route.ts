import { readInput, respond } from "@/lib/admin/http";
import { listSpecies, storeSpecies } from "@/lib/admin/species";
import { requireRole } from "@/lib/server/auth";

/** GET /api/admin/species (admin, planner). */
export async function GET(): Promise<Response> {
  const auth = await requireRole(["admin", "planner"]);
  if (auth instanceof Response) {
    return auth;
  }
  return respond(() => listSpecies(auth.supabase));
}

/** POST /api/admin/species (admin, planner). */
export async function POST(request: Request): Promise<Response> {
  const auth = await requireRole(["admin", "planner"]);
  if (auth instanceof Response) {
    return auth;
  }
  const input = await readInput(request);
  return respond(() => storeSpecies(auth.supabase, input));
}
