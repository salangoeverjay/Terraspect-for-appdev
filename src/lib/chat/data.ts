/**
 * The reads the AI assistant needs beyond the core services: every barangay with its hazard, soil and
 * zoning rows (the context data, chips, entities and live calculation), and the environmental
 * restrictions with their barangays. Supabase-backed in production; tests pass a PGlite-backed one.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { completeZoneFromRow, createSupabaseCoreData, type ZoneRowWithEmbeds } from "@/lib/core/supabase-data";
import type { CoreDataSource, EnvironmentalRestriction, ZoneWithData } from "@/lib/core/types";

/** An environmental restriction with the names of the barangays it covers (one per zone_restrictions row). */
export type RestrictionWithZones = EnvironmentalRestriction & { zone_names: string[] };

export interface ChatDataSource {
  /** Every barangay with its hazard, soil and zoning rows, ordered by unit_name (as the database sorts it). */
  zonesWithRelations(): Promise<ZoneWithData[]>;
  /** Every environmental restriction with its barangays, by restriction_id. */
  restrictionsWithZones(): Promise<RestrictionWithZones[]>;
}

export type ChatData = CoreDataSource & ChatDataSource;

function rows<T>(result: { data: unknown; error: { message: string } | null }): T[] {
  if (result.error) {
    throw new Error(result.error.message);
  }

  return (result.data ?? []) as T[];
}

type RestrictionRow = EnvironmentalRestriction & { zone_restrictions?: Array<{ zone_units: { unit_name: string } | null }> | null };

/** Every read of the assistant through the given Supabase client (the server client; RLS applies). */
export function createSupabaseChatData(client: SupabaseClient): ChatData {
  return {
    ...createSupabaseCoreData(client),

    async zonesWithRelations() {
      const found = rows<ZoneRowWithEmbeds>(
        await client.from("zone_units").select("*, zone_hazard_data(*), zone_soil_data(*), zone_zoning_data(*)").order("unit_name"),
      );

      return found.map(completeZoneFromRow);
    },

    async restrictionsWithZones() {
      const found = rows<RestrictionRow>(
        await client.from("environmental_restrictions").select("*, zone_restrictions(zone_units(unit_name))").order("restriction_id"),
      );

      return found.map(({ zone_restrictions: links, ...restriction }) => ({
        ...restriction,
        zone_names: (links ?? []).flatMap((link) => (link.zone_units ? [link.zone_units.unit_name] : [])),
      }));
    },
  };
}

/**
 * Remembers each read for the rest of one request, so the context, the chips and the live calculation
 * share the queries (the data does not change within a request). Make one per request.
 */
export function memoizeChatData(source: ChatData): ChatData {
  const cache = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, load: () => Promise<T>): Promise<T> => {
    if (!cache.has(key)) {
      const promise = load();
      // A failed read is not remembered
      promise.catch(() => cache.delete(key));
      cache.set(key, promise);
    }

    return cache.get(key) as Promise<T>;
  };

  return {
    criteria: () => once("criteria", () => source.criteria()),
    zonesWithData: (options = {}) => once(`zonesWithData:${JSON.stringify(options.zoneUnitIds ?? null)}`, () => source.zonesWithData(options)),
    zoneRelations: (zoneUnitId) => once(`zoneRelations:${zoneUnitId}`, () => source.zoneRelations(zoneUnitId)),
    zonesWithReforestationSites: () => once("zonesWithReforestationSites", () => source.zonesWithReforestationSites()),
    mangroveSpecies: () => once("mangroveSpecies", () => source.mangroveSpecies()),
    zonesWithRelations: () => once("zonesWithRelations", () => source.zonesWithRelations()),
    restrictionsWithZones: () => once("restrictionsWithZones", () => source.restrictionsWithZones()),
  };
}
