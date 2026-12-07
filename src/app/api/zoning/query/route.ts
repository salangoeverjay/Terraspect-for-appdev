import type { NextRequest } from "next/server";
import { handle, placesSource } from "@/lib/places/server";
import { zoningQuery } from "@/lib/places/zoning-query";

/** GET /api/zoning/query (Laravel GET /zoning/query): zoning class areas by barangay and hazard condition. Public. */
export async function GET(request: NextRequest) {
  return handle(async () => zoningQuery(await placesSource(), request.nextUrl.searchParams));
}
