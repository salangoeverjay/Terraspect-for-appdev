import { respond } from "@/lib/reforestation/http";

/** GET /api/reforestation/sites: the mapped mangrove sites compared with the terrestrial model. */
export function GET() {
  return respond(async (service) => ({ data: await service.siteValidation() }));
}
