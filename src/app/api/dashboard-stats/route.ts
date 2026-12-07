import { dashboardStats } from "@/lib/places/dashboard";
import { ok } from "@/lib/places/result";
import { handle, placesSource } from "@/lib/places/server";

/** GET /api/dashboard-stats: barangay, hazard, restriction, species and report counts for the dashboard. Public. */
export async function GET() {
  return handle(async () => ok(await dashboardStats(await placesSource())));
}
