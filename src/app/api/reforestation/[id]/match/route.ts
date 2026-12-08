import { parseZoneId, respond, routeNotFound } from "@/lib/reforestation/http";

/** GET /api/reforestation/{id}/match: mangrove species by tidal zone for a study-area barangay. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const raw = (await params).id;
  const id = parseZoneId(raw);

  return id === null ? routeNotFound(`reforestation/${raw}/match`) : respond((service) => service.match(id));
}
