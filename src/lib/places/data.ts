/**
 * The reads of the places and map domain (barangay profiles, zoning query, environmental summary,
 * dashboard stats, map query interpreter), beyond what the core data source already offers.
 *
 * Each method returns rows the way supabase-js returns them (numeric columns as numbers, relations
 * embedded), ordered as the Laravel query reads them, so the domain code stays pure and testable.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseCoreData } from "@/lib/core/supabase-data";
import type {
  CoreDataSource,
  EnvironmentalRestriction,
  MangroveSpecies,
  ReforestationSite,
  ZoneHazardData,
  ZoneSoilData,
  ZoneUnit,
  ZoneZoningData,
} from "@/lib/core/types";

/** GET /barangays columns (zone_units ordered by unit_name). */
export type BarangayListRow = Pick<ZoneUnit, "zone_unit_id" | "unit_name" | "unit_type" | "settlement_tier" | "total_area_ha">;

/** A zone with every relation the profile reads (Laravel's `with([...])` in BarangayProfileController::show). */
export type ZoneProfileRow = ZoneUnit & {
  hazard_data: ZoneHazardData | null;
  soil_data: ZoneSoilData | null;
  /** By id (the hosted heap order Laravel reads). */
  zoning_data: ZoneZoningData[];
  /** By zone_restrictions.id (the pivot order Laravel reads). */
  restrictions: EnvironmentalRestriction[];
  /** By id. */
  reforestation_sites: ReforestationSite[];
};

/** A zone_zoning_data row with its barangay name (Laravel's `with('zoneUnit:zone_unit_id,unit_name')`). */
export type ZoningRowWithZone = ZoneZoningData & { unit_name: string };

/** A barangay that has hazard data, with that data (EnvironmentalController::data). */
export type ZoneWithHazard = Pick<ZoneUnit, "zone_unit_id" | "unit_name" | "unit_type"> & { hazard_data: ZoneHazardData };

/** An environmental restriction with the names of its barangays, in pivot order. */
export type RestrictionWithZones = EnvironmentalRestriction & { zone_names: string[] };

export interface PlacesDataSource {
  /** zone_units ordered by unit_name (GET /barangays, the map interpreter's barangay list). */
  barangayList(): Promise<BarangayListRow[]>;
  /** One zone with its relations, or null when there is no such zone. */
  zoneProfile(zoneUnitId: number): Promise<ZoneProfileRow | null>;
  /** zone_zoning_data rows other than NONE, by id, limited to the given codes and barangays when non-empty. */
  zoningRows(filter: { zones: string[]; barangays: number[] }): Promise<ZoningRowWithZone[]>;
  /** Which of the given ids are zone_unit_ids (the `exists:zone_units,zone_unit_id` rule). */
  existingZoneIds(ids: number[]): Promise<number[]>;
  /** Zones that have hazard data, ordered by unit_name, with their first hazard row. */
  zonesWithHazard(): Promise<ZoneWithHazard[]>;
  /** Every restriction by restriction_id, with its barangays' names. */
  restrictionsWithZones(): Promise<RestrictionWithZones[]>;
  /** Every zone_hazard_data row, by id. */
  hazardRows(): Promise<ZoneHazardData[]>;
  /** True mangrove species (category 'true_mangrove') by list_order. */
  trueMangroveSpecies(): Promise<MangroveSpecies[]>;
  /** Reports whose status is not Archived, all of them whoever asks (public.active_report_count()). */
  activeReportCount(): Promise<number>;
  /** Number of zone_units rows. */
  zoneCount(): Promise<number>;
}

/** Everything the places domain reads: the core reads (scoring, study area) and its own. */
export type PlacesSource = CoreDataSource & PlacesDataSource;

type QueryResult = { data: unknown; error: { message: string } | null; count?: number | null };

function rows<T>(result: QueryResult): T[] {
  if (result.error) {
    throw new Error(result.error.message);
  }

  return (result.data ?? []) as T[];
}

function count(result: QueryResult): number {
  if (result.error) {
    throw new Error(result.error.message);
  }

  return result.count ?? 0;
}

const byId = <T extends { id: number }>(list: T[] | null | undefined): T[] => [...(list ?? [])].sort((a, b) => a.id - b.id);

/** One PostgREST embed as a list (one-to-many embeds are arrays; to-one embeds are objects). */
const asList = <T>(value: T[] | T | null | undefined): T[] => (Array.isArray(value) ? value : value == null ? [] : [value]);

type ProfileEmbeds = ZoneUnit & {
  zone_hazard_data?: ZoneHazardData[] | null;
  zone_soil_data?: ZoneSoilData[] | null;
  zone_zoning_data?: ZoneZoningData[] | null;
  zone_restrictions?: { id: number; environmental_restrictions: EnvironmentalRestriction | EnvironmentalRestriction[] | null }[] | null;
  reforestation_sites?: ReforestationSite[] | null;
};

/** A profile row from a zone with PostgREST embeds (also used by the tests' SQL source). */
export function zoneProfileFromRow(row: ProfileEmbeds): ZoneProfileRow {
  const {
    zone_hazard_data: hazard,
    zone_soil_data: soil,
    zone_zoning_data: zoning,
    zone_restrictions: pivots,
    reforestation_sites: sites,
    ...zone
  } = row;

  return {
    ...(zone as ZoneUnit),
    hazard_data: byId(hazard)[0] ?? null,
    soil_data: byId(soil)[0] ?? null,
    zoning_data: byId(zoning),
    restrictions: byId(pivots ?? []).flatMap((pivot) => asList(pivot.environmental_restrictions)),
    reforestation_sites: byId(sites),
  };
}

/** The places reads through a Supabase client (pass the server client; RLS applies). */
export function createSupabasePlacesData(client: SupabaseClient): PlacesDataSource {
  return {
    async barangayList() {
      return rows<BarangayListRow>(
        await client.from("zone_units").select("zone_unit_id, unit_name, unit_type, settlement_tier, total_area_ha").order("unit_name"),
      );
    },

    async zoneProfile(zoneUnitId) {
      const found = rows<ProfileEmbeds>(
        await client
          .from("zone_units")
          .select(
            "*, zone_hazard_data(*), zone_soil_data(*), zone_zoning_data(*), zone_restrictions(id, environmental_restrictions(*)), reforestation_sites(*)",
          )
          .eq("zone_unit_id", zoneUnitId)
          .limit(1),
      );

      return found[0] ? zoneProfileFromRow(found[0]) : null;
    },

    async zoningRows({ zones, barangays }) {
      let query = client.from("zone_zoning_data").select("*, zone_units(unit_name)").neq("zoning_code", "NONE").order("id");
      if (zones.length > 0) {
        query = query.in("zoning_code", zones);
      }
      if (barangays.length > 0) {
        query = query.in("zone_unit_id", barangays);
      }

      return rows<ZoneZoningData & { zone_units: { unit_name: string } | { unit_name: string }[] | null }>(await query).map((row) => {
        const { zone_units: zone, ...zoning } = row;

        return { ...zoning, unit_name: asList(zone)[0]?.unit_name ?? "" };
      });
    },

    async existingZoneIds(ids) {
      if (ids.length === 0) {
        return [];
      }

      return rows<{ zone_unit_id: number }>(await client.from("zone_units").select("zone_unit_id").in("zone_unit_id", ids)).map((row) =>
        Number(row.zone_unit_id),
      );
    },

    async zonesWithHazard() {
      return rows<Pick<ZoneUnit, "zone_unit_id" | "unit_name" | "unit_type"> & { zone_hazard_data: ZoneHazardData[] | ZoneHazardData }>(
        await client.from("zone_units").select("zone_unit_id, unit_name, unit_type, zone_hazard_data!inner(*)").order("unit_name"),
      ).map(({ zone_hazard_data: hazard, ...zone }) => ({ ...zone, hazard_data: byId(asList(hazard))[0] }));
    },

    async restrictionsWithZones() {
      return rows<EnvironmentalRestriction & { zone_restrictions: { id: number; zone_units: { unit_name: string } | { unit_name: string }[] | null }[] | null }>(
        await client.from("environmental_restrictions").select("*, zone_restrictions(id, zone_units(unit_name))").order("restriction_id"),
      ).map(({ zone_restrictions: pivots, ...restriction }) => ({
        ...restriction,
        zone_names: byId(pivots ?? []).flatMap((pivot) => asList(pivot.zone_units).map((zone) => zone.unit_name)),
      }));
    },

    async hazardRows() {
      return rows<ZoneHazardData>(await client.from("zone_hazard_data").select("*").order("id"));
    },

    async trueMangroveSpecies() {
      return rows<MangroveSpecies>(await client.from("mangrove_species").select("*").eq("category", "true_mangrove").order("list_order"));
    },

    async activeReportCount() {
      // SECURITY DEFINER function (supabase/schema.sql): RLS hides reports from visitors, not their count
      const { data, error } = await client.rpc("active_report_count");
      if (error) {
        throw new Error(error.message);
      }

      return Number(data ?? 0);
    },

    async zoneCount() {
      return count(await client.from("zone_units").select("zone_unit_id", { count: "exact", head: true }));
    },
  };
}

/** The core and places reads through one Supabase client. */
export function createPlacesSource(client: SupabaseClient): PlacesSource {
  return { ...createSupabaseCoreData(client), ...createSupabasePlacesData(client) };
}
