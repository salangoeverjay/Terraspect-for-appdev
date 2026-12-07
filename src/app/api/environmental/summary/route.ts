import { environmentalData } from "@/lib/places/environmental";
import { ok } from "@/lib/places/result";
import { handle, placesSource } from "@/lib/places/server";

/** GET /api/environmental/summary (Laravel GET /environmental/summary): hazards, restrictions and watersheds. Public. */
export async function GET() {
  return handle(async () => ok(await environmentalData(await placesSource())));
}
