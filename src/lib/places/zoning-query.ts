/**
 * Port of App\Http\Controllers\ZoningQueryController. Zoning query: area of chosen Integrated Zoning Map
 * classes, per barangay, optionally limited to the part under very-high flood or high landslide
 * susceptibility (MGB 2020).
 *
 * GET /zoning/query?zones[]=PA&barangays[]=3&hazard=flood&min_area_ha=1
 */
import { phpRound, toFloat } from "@/lib/core/php";
import { SUITABILITY_CONFIG } from "@/lib/core/suitability-config";
import type { PlacesSource, ZoningRowWithZone } from "./data";
import { isPhpInteger, parseQuery, phpIsNumeric, PhpArray, ValidationErrors, type InputValue } from "./laravel-request";
import { ok, type JsonResult } from "./result";

export const HAZARDS: Readonly<Record<string, string>> = {
  any: "All land in the zone",
  flood: "Very high flood susceptibility",
  landslide: "High landslide susceptibility",
  hazard_free: "Outside very high flood and high landslide areas",
};

/** The Integrated Zoning Map class codes: constraint labels without an underscore. */
export function zoningCodes(): string[] {
  return Object.keys(SUITABILITY_CONFIG.constraint_labels).filter((code) => !code.includes("_"));
}

type MatchedRow = {
  zone_unit_id: number;
  barangay: string;
  zone: string;
  zone_label: string;
  zone_area_ha: number;
  flood_very_high_ha: number;
  landslide_high_ha: number;
  matched_ha: number;
};

/** Hectares of the zone that satisfy the hazard condition. */
function matchedArea(row: ZoningRowWithZone, hazard: string): number {
  const area = toFloat(row.area_ha);
  const flood = toFloat(row.flood_very_high_ha);
  const landslide = toFloat(row.landslide_high_ha);

  const value = hazard === "flood" ? flood : hazard === "landslide" ? landslide : hazard === "hazard_free" ? Math.max(0, area - flood - landslide) : area;

  return phpRound(value, 2);
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** Collection::sortByDesc (stable). */
const sortByDesc = <T>(list: T[], value: (item: T) => number): T[] => [...list].sort((a, b) => value(b) - value(a));

/** Matched hectares grouped by one key, largest first. */
function totals<K, D extends object>(rows: MatchedRow[], key: (row: MatchedRow) => K, describe: (row: MatchedRow) => D): (D & { matched_ha: number })[] {
  const groups = new Map<K, MatchedRow[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) {
      group.push(row);
    } else {
      groups.set(key(row), [row]);
    }
  }

  const summed = [...groups.values()].map((group) => ({ ...describe(group[0]), matched_ha: phpRound(sum(group.map((row) => row.matched_ha)), 2) }));

  return sortByDesc(summed, (entry) => entry.matched_ha);
}

const isPresent = (value: InputValue | undefined): value is Exclude<InputValue, null> => value !== undefined && value !== null;

/** Runs the zoning query for the request's query string; a 422 with Laravel's messages when it is invalid. */
export async function zoningQuery(source: PlacesSource, search: URLSearchParams): Promise<JsonResult> {
  const labels: Readonly<Record<string, string>> = SUITABILITY_CONFIG.constraint_labels;
  const codes = zoningCodes();
  const input = parseQuery(search);

  const zonesInput = input.get("zones");
  const barangaysInput = input.get("barangays");
  const hazardInput = input.get("hazard");
  const minAreaInput = input.get("min_area_ha");

  // Rules in Laravel's order: the plain fields first, then the expanded zones.* and barangays.* keys
  const errors = new ValidationErrors();
  if (isPresent(zonesInput) && !(zonesInput instanceof PhpArray)) {
    errors.add("zones", "The :attribute field must be an array.");
  }
  if (isPresent(barangaysInput) && !(barangaysInput instanceof PhpArray)) {
    errors.add("barangays", "The :attribute field must be an array.");
  }
  if (isPresent(hazardInput) && !(typeof hazardInput !== "object" && Object.hasOwn(HAZARDS, String(hazardInput)))) {
    errors.add("hazard", "The selected :attribute is invalid.");
  }
  if (isPresent(minAreaInput)) {
    if (!phpIsNumeric(minAreaInput)) {
      errors.add("min_area_ha", "The :attribute field must be a number.");
    } else if (toFloat(minAreaInput) < 0) {
      errors.add("min_area_ha", "The :attribute field must be at least 0.");
    }
  }

  if (zonesInput instanceof PhpArray) {
    for (const [key, zone] of zonesInput.entries) {
      if (typeof zone !== "string") {
        errors.add(`zones.${key}`, "The :attribute field must be a string.");
      }
      if (zone instanceof PhpArray || !codes.includes(zone === null ? "" : String(zone))) {
        errors.add(`zones.${key}`, "The selected :attribute is invalid.");
      }
    }
  }

  if (barangaysInput instanceof PhpArray) {
    const candidates = barangaysInput
      .values()
      .filter((value) => isPhpInteger(value))
      .map((value) => Number(value));
    const existing = new Set(await source.existingZoneIds([...new Set(candidates)].filter(Number.isSafeInteger)));

    for (const [key, id] of barangaysInput.entries) {
      const integer = isPhpInteger(id);
      if (!integer) {
        errors.add(`barangays.${key}`, "The :attribute field must be an integer.");
      }
      // pgsql would reject a non-integer in the exists query; it counts as not existing here
      if (!integer || !existing.has(Number(id))) {
        errors.add(`barangays.${key}`, "The selected :attribute is invalid.");
      }
    }
  }

  if (!errors.empty) {
    return errors.toResult();
  }

  const zones = zonesInput instanceof PhpArray ? zonesInput : new PhpArray();
  const barangays = barangaysInput instanceof PhpArray ? barangaysInput : new PhpArray();
  const hazard = isPresent(hazardInput) ? String(hazardInput) : "any";
  const minArea = isPresent(minAreaInput) ? toFloat(minAreaInput) : 0;

  const zoningRows = await source.zoningRows({
    zones: zones.values().map(String),
    barangays: barangays.values().map(Number),
  });

  const rows = sortByDesc(
    zoningRows
      .map(
        (row): MatchedRow => ({
          zone_unit_id: Number(row.zone_unit_id),
          barangay: row.unit_name,
          zone: row.zoning_code,
          zone_label: Object.hasOwn(labels, row.zoning_code) ? labels[row.zoning_code] : row.zoning_code,
          zone_area_ha: toFloat(row.area_ha),
          flood_very_high_ha: toFloat(row.flood_very_high_ha),
          landslide_high_ha: toFloat(row.landslide_high_ha),
          matched_ha: matchedArea(row, hazard),
        }),
      )
      .filter((row) => row.matched_ha > 0 && row.matched_ha >= minArea),
    (row) => row.matched_ha,
  );

  return ok({
    data: {
      filters: {
        zones: zones.toJSON(),
        barangays: barangays.toJSON(),
        hazard,
        hazard_label: HAZARDS[hazard],
        min_area_ha: minArea,
      },
      total_ha: phpRound(sum(rows.map((row) => row.matched_ha)), 2),
      barangay_count: new Set(rows.map((row) => row.zone_unit_id)).size,
      by_zone: totals(
        rows,
        (row) => row.zone,
        (row) => ({ zone: row.zone, zone_label: row.zone_label }),
      ),
      by_barangay: totals(
        rows,
        (row) => row.zone_unit_id,
        (row) => ({ zone_unit_id: row.zone_unit_id, barangay: row.barangay }),
      ),
      rows,
      source: "Integrated Zoning Map C.Y. 2020-2029 (digitized) within PSA 2023 barangay boundaries; MGB 2020 flood and landslide susceptibility",
      note: hazard === "hazard_free" ? "Hazard-free area = zone area minus very high flood and high landslide areas (the two rarely overlap)." : null,
    },
  });
}
