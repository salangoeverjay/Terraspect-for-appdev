// PGlite loaded with supabase/schema.sql + seed.sql, and a CoreDataSource over it whose rows have the
// shape supabase-js returns (embedded relations as arrays, numeric columns as JSON numbers).
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { zoneRelationsFromRow, zoneWithDataFromRow, type ZoneRowWithEmbeds } from "@/lib/core/supabase-data";
import type { CoreDataSource, MangroveSpecies, SuitabilityCriterion, ZoneUnit } from "@/lib/core/types";

/** A fresh in-memory Postgres with Supabase's auth schema stubbed, the schema and the seed loaded. */
export async function seededDatabase(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    grant usage on schema public to anon, authenticated;
    alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated;
    alter default privileges in schema public grant usage on sequences to anon, authenticated;
  `);
  await db.exec(readFileSync("supabase/schema.sql", "utf8"));
  await db.exec(readFileSync("supabase/seed.sql", "utf8"));
  return db;
}

/** Rows as JSON, like PostgREST serialises them. */
async function jsonRows<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T[]> {
  const result = await db.query<{ row: T }>(sql, params);
  return result.rows.map((r) => r.row);
}

const ZONE_WITH_EMBEDS = `
  to_jsonb(z) || jsonb_build_object(
    'zone_hazard_data', (select coalesce(jsonb_agg(to_jsonb(h) order by h.id), '[]') from zone_hazard_data h where h.zone_unit_id = z.zone_unit_id),
    'zone_soil_data', (select coalesce(jsonb_agg(to_jsonb(s) order by s.id), '[]') from zone_soil_data s where s.zone_unit_id = z.zone_unit_id),
    'zone_zoning_data', (select coalesce(jsonb_agg(to_jsonb(g) order by g.id desc), '[]') from zone_zoning_data g where g.zone_unit_id = z.zone_unit_id)
  )`;

/** Counts the queries each method runs, so tests can check caching. */
export type CountingDataSource = CoreDataSource & { calls: Record<string, number> };

export function sqlCoreData(db: PGlite): CountingDataSource {
  const calls: Record<string, number> = {};
  const count = (name: string) => {
    calls[name] = (calls[name] ?? 0) + 1;
  };

  return {
    calls,
    async criteria() {
      count("criteria");
      return jsonRows<SuitabilityCriterion>(db, "select to_jsonb(c) as row from suitability_criteria c order by criteria_id");
    },
    async zonesWithData(options = {}) {
      count("zonesWithData");
      const ids = options.zoneUnitIds;
      const rows = await jsonRows<ZoneRowWithEmbeds>(
        db,
        `select ${ZONE_WITH_EMBEDS} as row from zone_units z
         where exists (select 1 from zone_hazard_data h where h.zone_unit_id = z.zone_unit_id)
         ${ids ? "and z.zone_unit_id = any($1::bigint[])" : ""}
         order by z.zone_unit_id`,
        ids ? [ids] : [],
      );
      return rows.map(zoneWithDataFromRow);
    },
    async zoneRelations(zoneUnitId) {
      count("zoneRelations");
      const rows = await jsonRows<ZoneRowWithEmbeds>(db, `select ${ZONE_WITH_EMBEDS} as row from zone_units z where z.zone_unit_id = $1`, [zoneUnitId]);
      return zoneRelationsFromRow(rows[0] ?? {});
    },
    async zonesWithReforestationSites() {
      count("zonesWithReforestationSites");
      return jsonRows<ZoneUnit>(
        db,
        `select to_jsonb(z) as row from zone_units z
         where exists (select 1 from reforestation_sites r where r.zone_unit_id = z.zone_unit_id)
         order by z.unit_name`,
      );
    },
    async mangroveSpecies() {
      count("mangroveSpecies");
      return jsonRows<MangroveSpecies>(db, "select to_jsonb(m) as row from mangrove_species m order by list_order");
    },
  };
}
