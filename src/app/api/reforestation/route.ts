import { respond } from "@/lib/reforestation/http";

/** GET /api/reforestation: the study-area barangays and the study-area note. */
export function GET() {
  return respond((service) => service.index());
}
