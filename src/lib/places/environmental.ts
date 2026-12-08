/**
 * Port of App\Http\Controllers\EnvironmentalController. Environmental overview from verified data: CLUP
 * flood (PF-19) and liquefaction (PF-26) tables, the MGB 2020 landslide map, restrictions built from the
 * Integrated Zoning Map and the mangrove sites, and the CLUP sub-watersheds (Tables PF-4 and PF-5) as
 * information.
 *
 * GET /environmental/summary returns environmentalData(); GET /environmental/report (dompdf) became the
 * print page /print/environmental, which renders the same data plus reportMeta().
 */
import { createHash } from "node:crypto";
import { phpRound, toFloat } from "@/lib/core/php";
import { SUITABILITY_CONFIG } from "@/lib/core/suitability-config";
import type { PlacesSource } from "./data";

export type Watershed = { name: string; area_ha: number; share_pct: number; barangays: string[] };

/** CLUP Table PF-4 (area) and Table PF-5 (barangays traversed); "Dalisay" in the CLUP is New Malaga. */
export const WATERSHEDS: readonly Watershed[] = [
  { name: "Tuganay River Watershed", area_ha: 8109.16, share_pct: 32.28, barangays: ["A.O. Floirendo", "New Malaga", "Dapco", "Lower Panaga", "Manay", "Nanyo", "New Malitbog", "Quezon", "Sindaton", "Southern Davao", "Tibungol"] },
  { name: "Lasang River Watershed", area_ha: 6144.5, share_pct: 24.46, barangays: ["Cacao", "Cagangohan", "Consolacion", "New Malaga", "Datu Abdul Dadia", "Gredu", "J.P. Laurel", "Kasilak", "Katipunan", "Kauswagan", "Little Panay", "Maduao", "Manay", "Nanyo", "New Malitbog", "Upper Licanan"] },
  { name: "Bunawan River Watershed", area_ha: 7724.92, share_pct: 30.75, barangays: ["Buenavista", "Cacao", "Consolacion", "Katipunan", "Katualan", "Kauswagan", "Kiotoy", "Mabunao", "Maduao", "Malativas", "San Nicolas", "San Roque", "Santa Cruz", "Tagpore", "Upper Licanan", "Waterfall"] },
  { name: "Panabo Creek Watershed", area_ha: 3144.42, share_pct: 12.52, barangays: ["Cagangohan", "Datu Abdul Dadia", "Gredu", "J.P. Laurel", "Nanyo", "New Pandan", "New Visayas", "Quezon", "Salvacion", "San Francisco", "San Pedro", "San Vicente", "Southern Davao", "Santo Nino"] },
];

export type HazardRow = {
  zone_unit_id: number;
  unit_name: string;
  unit_type: string;
  flood_high_ha: number;
  flood_any_ha: number;
  flood_high_share: number;
  landslide_high_ha: number;
  landslide_moderate_ha: number;
  liquefaction_hsa_ha: number;
  has_flood: boolean;
  has_landslide: boolean;
};

export type RestrictionRow = {
  restriction_id: number;
  restriction_name: string;
  restriction_type: string;
  level: string;
  description: string | null;
  zone_count: number;
  zones: string[];
};

export type EnvironmentalData = {
  flood_risk_count: number;
  landslide_count: number;
  liquefaction_count: number;
  restricted_count: number;
  protected_count: number;
  flood_zones: HazardRow[];
  hazards: HazardRow[];
  restrictions: RestrictionRow[];
  watersheds: Watershed[];
  not_loaded: string;
  sources: { flood: string; liquefaction: string; landslide: string; restrictions: string; watersheds: string };
};

const uniqueCount = (values: string[]) => new Set(values).size;

/** The environmental overview (the body of GET /environmental/summary). */
export async function environmentalData(source: PlacesSource): Promise<EnvironmentalData> {
  const [zones, restrictionRows] = await Promise.all([source.zonesWithHazard(), source.restrictionsWithZones()]);

  // Hazard hectares per barangay from the verified sources
  const hazards: HazardRow[] = zones.map((zone) => {
    const h = zone.hazard_data;
    const high = toFloat(h.flood_high_ha);
    const floodTotal = high + toFloat(h.flood_moderate_ha) + toFloat(h.flood_low_ha) + toFloat(h.flood_none_ha);

    return {
      zone_unit_id: Number(zone.zone_unit_id),
      unit_name: zone.unit_name,
      unit_type: zone.unit_type,
      flood_high_ha: phpRound(high, 2),
      flood_any_ha: phpRound(high + toFloat(h.flood_moderate_ha) + toFloat(h.flood_low_ha), 2),
      flood_high_share: floodTotal > 0 ? phpRound(high / floodTotal, 4) : 0,
      landslide_high_ha: phpRound(toFloat(h.landslide_high_ha), 2),
      landslide_moderate_ha: phpRound(toFloat(h.landslide_moderate_ha), 2),
      liquefaction_hsa_ha: phpRound(toFloat(h.liquefaction_hsa_ha), 2),
      has_flood: Boolean(h.has_flood),
      has_landslide: Boolean(h.has_landslide),
    };
  });

  const levels: Readonly<Record<string, string>> = SUITABILITY_CONFIG.restriction_types;
  const restrictions: RestrictionRow[] = restrictionRows.map((r) => ({
    restriction_id: Number(r.restriction_id),
    restriction_name: r.restriction_name,
    restriction_type: r.restriction_type,
    level: Object.hasOwn(levels, r.restriction_type) ? levels[r.restriction_type] : "regulated",
    description: r.description,
    zone_count: r.zone_names.length,
    // PHP sort(): byte order for these ASCII names
    zones: [...r.zone_names].sort(),
  }));

  const protectedTypes = Object.keys(levels).filter((type) => levels[type] === "protected");
  const floodZones = hazards.filter((z) => z.flood_high_ha > 0);

  return {
    flood_risk_count: floodZones.length,
    landslide_count: hazards.filter((z) => z.has_landslide).length,
    liquefaction_count: hazards.filter((z) => z.liquefaction_hsa_ha > 0).length,
    restricted_count: uniqueCount(restrictions.flatMap((r) => r.zones)),
    protected_count: uniqueCount(restrictions.filter((r) => protectedTypes.includes(r.restriction_type)).flatMap((r) => r.zones)),
    // Collection::sortByDesc is a stable sort
    flood_zones: [...floodZones].sort((a, b) => b.flood_high_ha - a.flood_high_ha),
    hazards,
    restrictions,
    watersheds: WATERSHEDS.map((w) => ({ ...w, barangays: [...w.barangays] })),
    not_loaded: "Storm surge, drought and sea level rise per barangay are not loaded yet (no verified source in TerraSpec).",
    sources: {
      flood: "CLUP Table PF-19 (DENR-MGB XI, 2020)",
      liquefaction: "CLUP Table PF-26 (MGB-XI and CDRRMO, 2020)",
      landslide: "MGB 2020 landslide susceptibility map within PSA 2023 barangay boundaries",
      restrictions: "Integrated Zoning Map 2020-2029 (digitized) and verified mangrove sites",
      watersheds: "CLUP Tables PF-4 and PF-5",
    },
  };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type ReportMeta = { generated_at: string; report_id: string; file_name: string };

/**
 * The report header values, as EnvironmentalController::report computes them in the app timezone (UTC):
 * generated_at = now()->format('F j, Y · g:i A'), report_id = 'ENV-' + the first 8 hex digits of
 * md5(unix timestamp), upper-cased; file_name is the PDF download name without '.pdf'.
 */
export function reportMeta(now: Date): ReportMeta {
  const hours = now.getUTCHours();
  const minutes = String(now.getUTCMinutes()).padStart(2, "0");
  const timestamp = Math.floor(now.getTime() / 1000);
  const ymd = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}`;

  return {
    generated_at: `${MONTHS[now.getUTCMonth()]} ${now.getUTCDate()}, ${now.getUTCFullYear()} · ${hours % 12 || 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`,
    report_id: `ENV-${createHash("md5").update(String(timestamp)).digest("hex").slice(0, 8).toUpperCase()}`,
    file_name: `environmental-assessment-panabo-${ymd}`,
  };
}

/** PHP number_format($value, $decimals): half away from zero, comma thousands separator. */
export function numberFormat(value: number, decimals = 0): string {
  const fixed = Math.abs(phpRound(value, decimals)).toFixed(decimals);
  const [whole, fraction] = fixed.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const negative = phpRound(value, decimals) < 0;

  return `${negative ? "-" : ""}${grouped}${fraction ? `.${fraction}` : ""}`;
}
