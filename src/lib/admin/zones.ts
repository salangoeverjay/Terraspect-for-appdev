// Admin > Zones (AdminController::zones, updateZone).
import type { SupabaseClient } from "@supabase/supabase-js";
import { decimalString, type Numeric } from "@/lib/core/php";
import { modelNotFound, nowTimestamp, unwrap } from "./http";
import { validate, validationErrorResponse, type Rules } from "./validation";

/** The columns the Zones table lists, in Laravel's select order. */
export const ZONE_LIST_COLUMNS = [
  "zone_unit_id",
  "unit_name",
  "unit_type",
  "total_area_ha",
  "settlement_tier",
  "dominant_soil_type",
  "dominant_slope_class",
  "land_capability_class",
  "elevation_min",
  "elevation_max",
  "salinity_level",
] as const;

/** ZoneUnit's decimal casts. */
const DECIMAL_CASTS: Record<string, number> = { total_area_ha: 2, population_density: 2, saturation_index: 4 };

/** A zone row as Laravel serialises it: the decimal columns as fixed-point strings. */
export function serializeZone(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = key in DECIMAL_CASTS && value !== null && value !== undefined ? decimalString(value as Numeric, DECIMAL_CASTS[key]) : value;
  }
  return out;
}

/** GET /api/admin/zones: every barangay by name. */
export async function listZones(supabase: SupabaseClient): Promise<Response> {
  const rows = unwrap(await supabase.from("zone_units").select(ZONE_LIST_COLUMNS.join(", ")).order("unit_name")) as unknown as Record<string, unknown>[];
  return Response.json(rows.map(serializeZone));
}

/** PUT /api/admin/zones/{id}. The barangay name is not editable: the map boundaries, seeders and reports all match on it. */
export async function updateZone(supabase: SupabaseClient, id: number, input: unknown): Promise<Response> {
  const zone = unwrap(await supabase.from("zone_units").select("*").eq("zone_unit_id", id).maybeSingle()) as Record<string, unknown> | null;
  if (!zone) {
    return modelNotFound("ZoneUnit", id);
  }

  const rules: Rules = {
    unit_name: ["sometimes", { in: [String(zone.unit_name)] }],
    unit_type: ["required", { in: ["Urban", "Rural"] }],
    total_area_ha: ["required", "numeric", { min: 0 }],
    settlement_tier: ["required", { in: ["CBD", "Minor_Growth", "Emerging", "Satellite"] }],
    elevation_min: ["required", "integer", { min: 0 }],
    elevation_max: ["required", "integer", { min: 0 }],
    salinity_level: ["required", { in: ["None", "Low", "Med", "High"] }],
  };
  const result = await validate(input, rules, { "unit_name.in": "The barangay name cannot be changed." });
  if (!result.ok) {
    return validationErrorResponse(result.errors);
  }

  const changes = Object.fromEntries(Object.entries(result.data).filter(([key]) => key !== "unit_name"));
  const updated = unwrap(
    await supabase
      .from("zone_units")
      .update({ ...changes, updated_at: nowTimestamp() })
      .eq("zone_unit_id", id)
      .select("*")
      .maybeSingle(),
  ) as Record<string, unknown> | null;
  if (!updated) {
    return modelNotFound("ZoneUnit", id);
  }

  // Like the Eloquent model after update(): the saved row with the request's values in it
  return Response.json({ message: "Zone updated.", data: serializeZone({ ...updated, ...changes }) });
}
