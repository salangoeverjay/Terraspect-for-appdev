/**
 * Reads for the reforestation domain beyond the core services: the mapped sites with their barangay and
 * the environmental restrictions of a barangay. Pass the server Supabase client (RLS decides) or, in tests,
 * a source built over PGlite.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseCoreData } from "@/lib/core/supabase-data";
import type { CoreDataSource, ReforestationSite, ZoneUnit } from "@/lib/core/types";

export type SiteWithZone = ReforestationSite & { zone: ZoneUnit };

/** An environmental restriction with the zone_restrictions pivot, as Laravel's belongsToMany serialises it. */
export type ZoneRestrictionRow = {
  restriction_id: number;
  restriction_name: string;
  restriction_type: string;
  description: string | null;
  pivot: { zone_unit_id: number; restriction_id: number };
};

export interface ReforestationDataSource {
  /** `ZoneUnit::find($id)`: null when missing. */
  zone(zoneUnitId: number): Promise<ZoneUnit | null>;
  /** Every reforestation site by id, with its barangay (`ReforestationSite::with('zoneUnit')->orderBy('id')`). */
  sitesWithZones(): Promise<SiteWithZone[]>;
  /** The restrictions of a barangay, in pivot order. */
  restrictions(zoneUnitId: number): Promise<ZoneRestrictionRow[]>;
}

export type ReforestationSource = CoreDataSource & ReforestationDataSource;

type Failure = { message: string } | null;

function ensure<T>(result: { data: T | null; error: Failure }): T {
  if (result.error) {
    throw new Error(result.error.message);
  }

  return (result.data ?? []) as T;
}

type SiteRow = ReforestationSite & { zone_units: ZoneUnit | ZoneUnit[] | null };

type RestrictionJoinRow = {
  zone_unit_id: number;
  restriction_id: number;
  environmental_restrictions: Omit<ZoneRestrictionRow, "pivot"> | Omit<ZoneRestrictionRow, "pivot">[] | null;
};

const one = <T>(value: T | T[] | null): T | null => (Array.isArray(value) ? (value[0] ?? null) : value);

export function createSupabaseReforestationData(client: SupabaseClient): ReforestationDataSource {
  return {
    async zone(zoneUnitId) {
      const rows = ensure<ZoneUnit[]>(await client.from("zone_units").select("*").eq("zone_unit_id", zoneUnitId).limit(1));

      return rows[0] ?? null;
    },

    async sitesWithZones() {
      const rows = ensure<SiteRow[]>(await client.from("reforestation_sites").select("*, zone_units(*)").order("id"));

      return rows.flatMap(({ zone_units, ...site }) => {
        const zone = one(zone_units);

        return zone ? [{ ...site, zone }] : [];
      });
    },

    async restrictions(zoneUnitId) {
      const rows = ensure<RestrictionJoinRow[]>(
        await client
          .from("zone_restrictions")
          .select("zone_unit_id, restriction_id, environmental_restrictions(restriction_id, restriction_name, restriction_type, description)")
          .eq("zone_unit_id", zoneUnitId)
          .order("id"),
      );

      return rows.flatMap((row) => {
        const restriction = one(row.environmental_restrictions);

        return restriction
          ? [
              {
                restriction_id: restriction.restriction_id,
                restriction_name: restriction.restriction_name,
                restriction_type: restriction.restriction_type,
                description: restriction.description,
                pivot: { zone_unit_id: row.zone_unit_id, restriction_id: row.restriction_id },
              },
            ]
          : [];
      });
    },
  };
}

export function createSupabaseReforestationSource(client: SupabaseClient): ReforestationSource {
  return { ...createSupabaseCoreData(client), ...createSupabaseReforestationData(client) };
}
