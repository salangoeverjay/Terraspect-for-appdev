/**
 * Supabase-backed data source for the core services (SuitabilityScoreService, ReforestationStudyArea,
 * MangroveRecommendationService). Pass the server Supabase client (anon key + user cookies; RLS decides).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CoreDataSource,
  MangroveSpecies,
  SuitabilityCriterion,
  ZoneHazardData,
  ZoneRelations,
  ZoneSoilData,
  ZoneUnit,
  ZoneWithData,
  ZoneZoningData,
} from "./types";

/** A zone_units row with its relations embedded the way PostgREST returns them (one-to-many → arrays). */
export type ZoneRowWithEmbeds = Partial<ZoneUnit> & {
  zone_hazard_data?: ZoneHazardData[] | ZoneHazardData | null;
  zone_soil_data?: ZoneSoilData[] | ZoneSoilData | null;
  zone_zoning_data?: ZoneZoningData[] | null;
};

const ZONE_WITH_RELATIONS = "*, zone_hazard_data(*), zone_soil_data(*), zone_zoning_data(*)";

function first<T extends { id: number }>(value: T[] | T | null | undefined): T | null {
  if (Array.isArray(value)) {
    return [...value].sort((a, b) => a.id - b.id)[0] ?? null;
  }

  return value ?? null;
}

/** The relations of an embedded zone row: first hazard and soil row (Laravel hasOne), zoning rows by id. */
export function zoneRelationsFromRow(row: ZoneRowWithEmbeds): ZoneRelations {
  return {
    hazard_data: first(row.zone_hazard_data),
    soil_data: first(row.zone_soil_data),
    zoning_data: [...(row.zone_zoning_data ?? [])].sort((a, b) => a.id - b.id),
  };
}

function stripEmbeds(row: ZoneRowWithEmbeds): ZoneUnit {
  const { zone_hazard_data: _hazard, zone_soil_data: _soil, zone_zoning_data: _zoning, ...zone } = row;
  void _hazard;
  void _soil;
  void _zoning;

  return zone as ZoneUnit;
}

/**
 * A zone from a row with PostgREST embeds. Only the relations whose embed is in the row are set
 * (zone_hazard_data → hazard_data, zone_soil_data → soil_data, zone_zoning_data → zoning_data), so
 * SuitabilityScoreService.calculate() loads the missing ones, like Laravel's loadMissing().
 */
export function zoneWithDataFromRow(row: ZoneRowWithEmbeds): ZoneUnit & Partial<ZoneRelations> {
  const relations = zoneRelationsFromRow(row);
  const zone: ZoneUnit & Partial<ZoneRelations> = stripEmbeds(row);
  if ("zone_hazard_data" in row) {
    zone.hazard_data = relations.hazard_data;
  }
  if ("zone_soil_data" in row) {
    zone.soil_data = relations.soil_data;
  }
  if ("zone_zoning_data" in row) {
    zone.zoning_data = relations.zoning_data;
  }

  return zone;
}

/** A zone with all three relations, from a row selected with all three embeds (missing ones count as none). */
export function completeZoneFromRow(row: ZoneRowWithEmbeds): ZoneWithData {
  return { ...stripEmbeds(row), ...zoneRelationsFromRow(row) };
}

function rows<T>(result: { data: unknown; error: { message: string } | null }): T[] {
  if (result.error) {
    throw new Error(result.error.message);
  }

  return (result.data ?? []) as T[];
}

/** Every read the core services need, through the given Supabase client. */
export function createSupabaseCoreData(client: SupabaseClient): CoreDataSource {
  return {
    async criteria() {
      return rows<SuitabilityCriterion>(await client.from("suitability_criteria").select("*").order("criteria_id"));
    },

    async zonesWithData(options = {}) {
      let query = client
        .from("zone_units")
        .select("*, zone_hazard_data!inner(*), zone_soil_data(*), zone_zoning_data(*)")
        .order("zone_unit_id");
      if (options.zoneUnitIds) {
        query = query.in("zone_unit_id", options.zoneUnitIds);
      }

      return rows<ZoneRowWithEmbeds>(await query).map(completeZoneFromRow);
    },

    async zoneRelations(zoneUnitId) {
      const found = rows<ZoneRowWithEmbeds>(
        await client.from("zone_units").select(ZONE_WITH_RELATIONS).eq("zone_unit_id", zoneUnitId).limit(1),
      );

      return zoneRelationsFromRow(found[0] ?? {});
    },

    async zonesWithReforestationSites() {
      const found = rows<ZoneUnit & { reforestation_sites?: unknown }>(
        await client.from("zone_units").select("*, reforestation_sites!inner(id)").order("unit_name"),
      );

      return found.map((row) => {
        const { reforestation_sites: _sites, ...zone } = row;
        void _sites;

        return zone as ZoneUnit;
      });
    },

    async mangroveSpecies() {
      return rows<MangroveSpecies>(await client.from("mangrove_species").select("*").order("list_order"));
    },
  };
}

/** Either a Supabase client or an already-built data source (tests pass a PGlite-backed one). */
export type DataSourceInput<T> = SupabaseClient | T;

/** The data source for a Supabase client, or the given data source unchanged. */
export function resolveDataSource<T extends object>(input: DataSourceInput<T>): T {
  const isClient = typeof (input as SupabaseClient).from === "function" && typeof (input as SupabaseClient).auth === "object";

  return isClient ? (createSupabaseCoreData(input as SupabaseClient) as unknown as T) : (input as T);
}
