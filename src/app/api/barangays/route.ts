import { barangayIndex } from "@/lib/places/barangays";
import { handle, placesSource } from "@/lib/places/server";

/** GET /api/barangays (Laravel GET /barangays): every barangay, by name. Public. */
export async function GET() {
  return handle(async () => barangayIndex(await placesSource()));
}
