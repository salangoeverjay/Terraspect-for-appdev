// A SuitabilityStore over PGlite with rows shaped like supabase-js returns them, acting as a Supabase role
// so RLS applies: reads and writes run as the given user ("authenticated") or as a signed-out visitor.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import type { ZoneUnit } from "@/lib/core/types";
import { analysisIdsInRowOrder, criteriaUpsertRows, type AnalysisWithZone, type InsertedAnalysis, type SuitabilityStore, type ZoneWithLatestAnalysis } from "@/lib/suitability/store";

export const ADMIN = "00000000-0000-0000-0000-00000000000a";
export const PLANNER = "00000000-0000-0000-0000-00000000000b";
export const VIEWER = "00000000-0000-0000-0000-00000000000c";

/** Adds an admin, a planner and a viewer (auth.users + profiles). */
export async function addUsers(db: PGlite): Promise<void> {
  await db.exec(`
    insert into auth.users (id, email) values
      ('${ADMIN}', 'admin@panabo.gov.ph'), ('${PLANNER}', 'planner@panabo.gov.ph'), ('${VIEWER}', 'viewer@panabo.gov.ph');
    update public.profiles set role = 'admin' where id = '${ADMIN}';
    update public.profiles set role = 'planner' where id = '${PLANNER}';
    update public.profiles set role = 'viewer' where id = '${VIEWER}';
  `);
}

type Runner = PGlite | Transaction;

async function actAs(runner: Runner, userId: string | null): Promise<void> {
  await runner.exec(
    userId
      ? `select set_config('request.jwt.claim.sub', '${userId}', true); set local role authenticated;`
      : "select set_config('request.jwt.claim.sub', '', true); set local role anon;",
  );
}

/** Runs the callback in a transaction as the user (or anon); a thrown error rolls everything back. */
async function asUser<T>(db: PGlite, userId: string | null, callback: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await actAs(tx, userId);

    return callback(tx);
  });
}

async function jsonRows<T>(runner: Runner, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await runner.query<{ row: T }>(sql, params)).rows.map((r) => r.row);
}

export function sqlSuitabilityStore(db: PGlite, userId: string | null = null): SuitabilityStore {
  return {
    async zonesWithLatestAnalysis() {
      return asUser(db, userId, (tx) =>
        jsonRows<ZoneWithLatestAnalysis>(
          tx,
          `select to_jsonb(z) || jsonb_build_object('latest_analysis', (
             select jsonb_build_object('analysis_id', a.analysis_id, 'analysis_type', a.analysis_type, 'total_score', a.total_score,
                                       'suitability_level', a.suitability_level, 'date_created', a.date_created)
             from suitability_analyses a where a.zone_unit_id = z.zone_unit_id order by a.analysis_id desc limit 1)) as row
           from zone_units z order by z.unit_name`,
        ),
      );
    },

    async zonesByName() {
      return asUser(db, userId, (tx) => jsonRows<ZoneUnit>(tx, "select to_jsonb(z) as row from zone_units z order by z.unit_name"));
    },

    async findZone(zoneUnitId) {
      const rows = await asUser(db, userId, (tx) => jsonRows<ZoneUnit>(tx, "select to_jsonb(z) as row from zone_units z where z.zone_unit_id = $1", [zoneUnitId]));

      return rows[0] ?? null;
    },

    async findAnalysis(analysisId) {
      const rows = await asUser(db, userId, (tx) =>
        jsonRows<AnalysisWithZone>(
          tx,
          `select to_jsonb(a) || jsonb_build_object('zone_unit', (
             select jsonb_build_object('zone_unit_id', z.zone_unit_id, 'unit_name', z.unit_name, 'unit_type', z.unit_type)
             from zone_units z where z.zone_unit_id = a.zone_unit_id)) as row
           from suitability_analyses a where a.analysis_id = $1`,
          [analysisId],
        ),
      );

      return rows[0] ?? null;
    },

    async insertAnalyses(rows) {
      if (rows.length === 0) {
        return [];
      }

      return asUser(db, userId, async (tx) => {
        const inserted = await tx.query<InsertedAnalysis>(
          `insert into suitability_analyses (zone_unit_id, user_id, analysis_type, use_subtype, flood_score, slope_score, soil_score,
             population_score, saturation_score, liquefaction_score, total_score, suitability_level, criteria_breakdown, applied_weights,
             created_at, updated_at)
           select zone_unit_id, user_id, analysis_type, use_subtype, flood_score, slope_score, soil_score, population_score, saturation_score,
             liquefaction_score, total_score, suitability_level, criteria_breakdown, applied_weights, created_at, updated_at
           from json_populate_recordset(null::suitability_analyses, $1::json)
           returning analysis_id, zone_unit_id`,
          [JSON.stringify(rows)],
        );

        return analysisIdsInRowOrder(rows, inserted.rows);
      });
    },

    async criteriaCount() {
      const rows = await asUser(db, userId, (tx) => tx.query<{ count: number }>("select count(*)::int as count from suitability_criteria"));

      return rows.rows[0].count;
    },

    async updateCriteriaWeights(updates, updatedAt) {
      if (updates.length === 0) {
        return;
      }
      // The statement PostgREST runs for upsert(rows, { onConflict: "criteria_id" }): the payload's columns
      // (supabase-js sends the union of the rows' keys), INSERT … ON CONFLICT DO UPDATE of each of them
      const rows = criteriaUpsertRows(updates, updatedAt);
      const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
      for (const column of columns) {
        if (!/^[a-z_]+$/.test(column)) {
          throw new Error(`Unexpected column ${column}.`);
        }
      }
      const list = columns.join(", ");
      await asUser(db, userId, (tx) =>
        tx.query(
          `insert into suitability_criteria (${list})
           select ${list} from json_populate_recordset(null::suitability_criteria, $1::json)
           on conflict (criteria_id) do update set ${columns.map((column) => `${column} = excluded.${column}`).join(", ")}`,
          [JSON.stringify(rows)],
        ),
      );
    },
  };
}
