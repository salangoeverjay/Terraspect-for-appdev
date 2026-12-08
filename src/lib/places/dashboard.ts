/**
 * Port of App\Http\Controllers\DashboardStatsController (GET /api/dashboard-stats): barangay and hazard
 * counts, restrictions by severity, the mangrove species to highlight, and the active report count.
 */
import { toFloat } from "@/lib/core/php";
import { SUITABILITY_CONFIG } from "@/lib/core/suitability-config";
import type { PlacesSource } from "./data";

const CONSERVATION_PRIORITY = ["Vulnerable", "Near threatened"];

const ucfirst = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export async function dashboardStats(source: PlacesSource) {
  const [hazardRows, restrictionRows, species, reportCount, zoneCount] = await Promise.all([
    source.hazardRows(),
    source.restrictionsWithZones(),
    source.trueMangroveSpecies(),
    source.activeReportCount(),
    source.zoneCount(),
  ]);

  // Barangays with high hazard in verified sources: CLUP PF-19 high flood or MGB 2020 high landslide
  const flaggedCount = hazardRows.filter((h) => toFloat(h.flood_high_ha) > 0 || toFloat(h.landslide_high_ha) > 0).length;

  const breakdown = {
    flood: hazardRows.filter((h) => toFloat(h.flood_high_ha) > 0).length,
    landslide: hazardRows.filter((h) => toFloat(h.landslide_high_ha) > 0).length,
    liquefaction: hazardRows.filter((h) => toFloat(h.liquefaction_hsa_ha) > 0).length,
  };

  // Protected restrictions first ("high"), then regulated ones ("medium"); the sort is stable
  const levels: Readonly<Record<string, string>> = SUITABILITY_CONFIG.restriction_types;
  const restrictions = restrictionRows
    .map((r) => ({
      id: Number(r.restriction_id),
      name: r.restriction_name,
      type: r.restriction_type,
      severity: Object.hasOwn(levels, r.restriction_type) && levels[r.restriction_type] === "protected" ? "high" : "medium",
    }))
    .sort((a, b) => (a.severity === "high" ? 0 : 1) - (b.severity === "high" ? 0 : 1));

  // Mangrove reforestation study: true mangroves only, conservation priorities first, then list_order
  const priority = (status: string) => (CONSERVATION_PRIORITY.includes(status) ? 0 : 1);
  const highlighted = [...species]
    .sort((a, b) => priority(a.iucn_status) - priority(b.iucn_status) || a.list_order - b.list_order)
    .slice(0, 5)
    .map((s) => ({
      species_id: Number(s.id),
      common_name: s.local_name,
      scientific_name: s.scientific_name,
      iucn_status: s.iucn_status,
      tidal_zone: ucfirst(s.tidal_zone.replace(/_/g, " ")),
    }));

  return {
    zone_count: zoneCount,
    flagged_count: flaggedCount,
    report_count: reportCount,
    breakdown,
    restrictions,
    species: highlighted,
  };
}
