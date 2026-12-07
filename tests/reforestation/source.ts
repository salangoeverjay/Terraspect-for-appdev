// A ReforestationSource over PGlite: the core reads from the shared helper plus this domain's own queries.
import type { PGlite } from "@electric-sql/pglite";
import type { ReforestationSource, SiteWithZone, ZoneRestrictionRow } from "@/lib/reforestation/data";
import type { ZoneUnit } from "@/lib/core/types";
import { sqlCoreData } from "../helpers/pglite";

async function jsonRows<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<{ row: T }>(sql, params)).rows.map((r) => r.row);
}

export function sqlReforestationSource(db: PGlite): ReforestationSource {
  return {
    ...sqlCoreData(db),
    async zone(zoneUnitId) {
      return (await jsonRows<ZoneUnit>(db, "select to_jsonb(z) as row from zone_units z where zone_unit_id = $1", [zoneUnitId]))[0] ?? null;
    },
    async sitesWithZones() {
      return jsonRows<SiteWithZone>(
        db,
        `select to_jsonb(s) || jsonb_build_object('zone', to_jsonb(z)) as row
         from reforestation_sites s join zone_units z on z.zone_unit_id = s.zone_unit_id order by s.id`,
      );
    },
    async restrictions(zoneUnitId) {
      return jsonRows<ZoneRestrictionRow>(
        db,
        `select jsonb_build_object('restriction_id', e.restriction_id, 'restriction_name', e.restriction_name,
           'restriction_type', e.restriction_type, 'description', e.description,
           'pivot', jsonb_build_object('zone_unit_id', zr.zone_unit_id, 'restriction_id', zr.restriction_id)) as row
         from zone_restrictions zr join environmental_restrictions e on e.restriction_id = zr.restriction_id
         where zr.zone_unit_id = $1 order by zr.id`,
        [zoneUnitId],
      );
    },
  };
}
