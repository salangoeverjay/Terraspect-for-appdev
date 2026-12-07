// A PlacesSource over PGlite: the core reads from tests/helpers/pglite plus the places reads, with
// rows shaped like supabase-js returns them (numeric columns as JSON numbers, embeds as arrays).
import type { PGlite } from "@electric-sql/pglite";
import { zoneProfileFromRow, type PlacesSource } from "@/lib/places/data";
import { sqlCoreData } from "../helpers/pglite";

async function jsonRows<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T[]> {
  const result = await db.query<{ row: T }>(sql, params);
  return result.rows.map((r) => r.row);
}

async function scalar(db: PGlite, sql: string, params: unknown[] = []): Promise<number> {
  const result = await db.query<{ n: number | string }>(sql, params);
  return Number(result.rows[0]?.n ?? 0);
}

export function sqlPlacesSource(db: PGlite): PlacesSource {
  return {
    ...sqlCoreData(db),

    async barangayList() {
      return jsonRows(
        db,
        `select jsonb_build_object('zone_unit_id', zone_unit_id, 'unit_name', unit_name, 'unit_type', unit_type,
           'settlement_tier', settlement_tier, 'total_area_ha', total_area_ha) as row
         from zone_units order by unit_name`,
      );
    },

    async zoneProfile(zoneUnitId) {
      const found = await jsonRows<Parameters<typeof zoneProfileFromRow>[0]>(
        db,
        `select to_jsonb(z) || jsonb_build_object(
           'zone_hazard_data', (select coalesce(jsonb_agg(to_jsonb(h) order by h.id desc), '[]') from zone_hazard_data h where h.zone_unit_id = z.zone_unit_id),
           'zone_soil_data', (select coalesce(jsonb_agg(to_jsonb(s) order by s.id desc), '[]') from zone_soil_data s where s.zone_unit_id = z.zone_unit_id),
           'zone_zoning_data', (select coalesce(jsonb_agg(to_jsonb(g) order by g.id desc), '[]') from zone_zoning_data g where g.zone_unit_id = z.zone_unit_id),
           'zone_restrictions', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'environmental_restrictions', to_jsonb(r)) order by p.id desc), '[]')
                                 from zone_restrictions p join environmental_restrictions r using (restriction_id) where p.zone_unit_id = z.zone_unit_id),
           'reforestation_sites', (select coalesce(jsonb_agg(to_jsonb(f) order by f.id desc), '[]') from reforestation_sites f where f.zone_unit_id = z.zone_unit_id)
         ) as row
         from zone_units z where z.zone_unit_id = $1`,
        [zoneUnitId],
      );
      return found[0] ? zoneProfileFromRow(found[0]) : null;
    },

    async zoningRows({ zones, barangays }) {
      return jsonRows(
        db,
        `select to_jsonb(g) || jsonb_build_object('unit_name', z.unit_name) as row
         from zone_zoning_data g join zone_units z using (zone_unit_id)
         where g.zoning_code <> 'NONE'
           and (cardinality($1::text[]) = 0 or g.zoning_code = any($1::text[]))
           and (cardinality($2::bigint[]) = 0 or g.zone_unit_id = any($2::bigint[]))
         order by g.id`,
        [zones, barangays],
      );
    },

    async existingZoneIds(ids) {
      const result = await db.query<{ zone_unit_id: number | string }>("select zone_unit_id from zone_units where zone_unit_id = any($1::bigint[])", [ids]);
      return result.rows.map((r) => Number(r.zone_unit_id));
    },

    async zonesWithHazard() {
      return jsonRows(
        db,
        `select jsonb_build_object('zone_unit_id', z.zone_unit_id, 'unit_name', z.unit_name, 'unit_type', z.unit_type,
           'hazard_data', (select to_jsonb(h) from zone_hazard_data h where h.zone_unit_id = z.zone_unit_id order by h.id limit 1)) as row
         from zone_units z
         where exists (select 1 from zone_hazard_data h where h.zone_unit_id = z.zone_unit_id)
         order by z.unit_name`,
      );
    },

    async restrictionsWithZones() {
      return jsonRows(
        db,
        `select to_jsonb(r) || jsonb_build_object('zone_names',
           (select coalesce(jsonb_agg(z.unit_name order by p.id), '[]') from zone_restrictions p join zone_units z using (zone_unit_id) where p.restriction_id = r.restriction_id)) as row
         from environmental_restrictions r order by restriction_id`,
      );
    },

    async hazardRows() {
      return jsonRows(db, "select to_jsonb(h) as row from zone_hazard_data h order by id");
    },

    async trueMangroveSpecies() {
      return jsonRows(db, "select to_jsonb(m) as row from mangrove_species m where category = 'true_mangrove' order by list_order");
    },

    async activeReportCount() {
      // The same SECURITY DEFINER function the Supabase source calls with rpc(), in the caller's role
      return scalar(db, "select public.active_report_count() as n");
    },

    async zoneCount() {
      return scalar(db, "select count(*) as n from zone_units");
    },
  };
}

/** Loads a Laravel golden fixture. */
export async function fixture(file: string): Promise<{ request: { method: string; path: string; query: Record<string, unknown> }; status: number; body: unknown }> {
  const { readFileSync } = await import("node:fs");
  return JSON.parse(readFileSync(`tests/fixtures/laravel/${file}`, "utf8"));
}
