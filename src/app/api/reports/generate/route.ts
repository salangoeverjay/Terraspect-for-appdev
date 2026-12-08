import { readInput, respond } from "@/lib/admin/http";
import { RATE_LIMITS, rateLimit, rateLimitKey } from "@/lib/core/rate-limit";
import { createSupabaseCoreData } from "@/lib/core/supabase-data";
import { createSupabaseReportsData } from "@/lib/reports/data";
import { reportNarrator } from "@/lib/reports/narrative";
import { generateReport } from "@/lib/reports/service";
import { requireRole } from "@/lib/server/auth";

/**
 * POST /api/reports/generate (admin, planner; 10 per minute, sharing Laravel's throttle counter with
 * map interpret). Saves the report and answers with its print page, /print/report/{id}.
 */
export async function POST(request: Request): Promise<Response> {
  const auth = await requireRole(["admin", "planner"]);
  if (auth instanceof Response) {
    return auth;
  }
  const limited = rateLimit(rateLimitKey(RATE_LIMITS.reportGenerate, request, auth.user.id), RATE_LIMITS.reportGenerate);
  if (limited) {
    return limited;
  }

  const input = await readInput(request);
  return respond(() =>
    generateReport(
      { data: createSupabaseReportsData(auth.supabase), core: createSupabaseCoreData(auth.supabase), narrator: reportNarrator() },
      auth.user.id,
      input,
    ),
  );
}
