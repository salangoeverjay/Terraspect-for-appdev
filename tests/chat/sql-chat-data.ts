// A ChatData source over the PGlite database, with rows shaped like supabase-js returns them.
import type { PGlite } from "@electric-sql/pglite";
import type { ChatData, RestrictionWithZones } from "@/lib/chat/data";
import { completeZoneFromRow, type ZoneRowWithEmbeds } from "@/lib/core/supabase-data";
import { sqlCoreData } from "../helpers/pglite";

async function jsonRows<T>(db: PGlite, sql: string): Promise<T[]> {
  const result = await db.query<{ row: T }>(sql);
  return result.rows.map((r) => r.row);
}

export function sqlChatData(db: PGlite): ChatData & { calls: Record<string, number> } {
  const core = sqlCoreData(db);
  const count = (name: string) => {
    core.calls[name] = (core.calls[name] ?? 0) + 1;
  };

  return {
    ...core,
    async zonesWithRelations() {
      count("zonesWithRelations");
      const rows = await jsonRows<ZoneRowWithEmbeds>(
        db,
        `select to_jsonb(z) || jsonb_build_object(
           'zone_hazard_data', (select coalesce(jsonb_agg(to_jsonb(h) order by h.id), '[]') from zone_hazard_data h where h.zone_unit_id = z.zone_unit_id),
           'zone_soil_data', (select coalesce(jsonb_agg(to_jsonb(s) order by s.id), '[]') from zone_soil_data s where s.zone_unit_id = z.zone_unit_id),
           'zone_zoning_data', (select coalesce(jsonb_agg(to_jsonb(g) order by g.id), '[]') from zone_zoning_data g where g.zone_unit_id = z.zone_unit_id)
         ) as row
         from zone_units z order by z.unit_name`,
      );
      return rows.map(completeZoneFromRow);
    },
    async restrictionsWithZones() {
      count("restrictionsWithZones");
      return jsonRows<RestrictionWithZones>(
        db,
        `select to_jsonb(r) || jsonb_build_object(
           'zone_names', (select coalesce(jsonb_agg(z.unit_name order by zr.id), '[]') from zone_restrictions zr join zone_units z on z.zone_unit_id = zr.zone_unit_id where zr.restriction_id = r.restriction_id)
         ) as row
         from environmental_restrictions r order by r.restriction_id`,
      );
    },
  };
}
