import { respond } from "@/lib/admin/http";
import { createSupabaseReportsData } from "@/lib/reports/data";
import { reportArchive } from "@/lib/reports/service";
import { requireRole } from "@/lib/server/auth";

/** GET /api/reports (admin, planner): the report archive. */
export async function GET(): Promise<Response> {
  const auth = await requireRole(["admin", "planner"]);
  if (auth instanceof Response) {
    return auth;
  }
  return respond(() => reportArchive({ data: createSupabaseReportsData(auth.supabase) }));
}
