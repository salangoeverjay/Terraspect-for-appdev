import { parseZoneId, respond, routeNotFound } from "@/lib/reforestation/http";

/** GET /api/reforestation/{id}/report: the reforestation plan as JSON. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const raw = (await params).id;
  const id = parseZoneId(raw);

  return id === null ? routeNotFound(`reforestation/${raw}/report`) : respond((service) => service.report(id));
}
