/**
 * The suitability reads and writes beyond the core data source (zone listings, stored analyses, the AHP
 * weight columns), and their Supabase implementation. Pass the server Supabase client: it acts as the
 * signed-in user, so RLS decides (staff write analyses and weights; anyone reads).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SuitabilityAnalysis, SuitabilityCriterion, ZoneUnit } from "@/lib/core/types";

/** The latest stored analysis of a zone (Laravel's latestAnalysis: highest analysis_id). */
export type LatestAnalysis = Pick<SuitabilityAnalysis, "analysis_id" | "analysis_type" | "total_score" | "suitability_level" | "date_created">;

export type ZoneWithLatestAnalysis = ZoneUnit & { latest_analysis: LatestAnalysis | null };

export type AnalysisZone = Pick<ZoneUnit, "zone_unit_id" | "unit_name" | "unit_type">;

export type AnalysisWithZone = SuitabilityAnalysis & { zone_unit: AnalysisZone | null };

/** A suitability_analyses row to insert (SuitabilityAnalysis::create). */
export type NewSuitabilityAnalysis = {
  zone_unit_id: number;
  user_id: string | null;
  analysis_type: string;
  use_subtype: string | null;
  flood_score: number;
  slope_score: number;
  soil_score: number;
  population_score: number;
  saturation_score: number;
  liquefaction_score: number;
  total_score: number;
  suitability_level: string;
  criteria_breakdown: Record<string, unknown>;
  applied_weights: Record<string, number>;
  created_at: string;
  updated_at: string;
};

/** New values for some weight columns of one criterion. */
export type CriterionWeightUpdate = {
  criterion: SuitabilityCriterion;
  values: Partial<Record<"default_weight" | "commercial_weight" | "residential_weight" | "industrial_weight" | "agricultural_weight" | "reforestation_weight", number>>;
};

export interface SuitabilityStore {
  /** Every zone by unit_name, with its latest analysis. */
  zonesWithLatestAnalysis(): Promise<ZoneWithLatestAnalysis[]>;
  /** Every zone by unit_name. */
  zonesByName(): Promise<ZoneUnit[]>;
  findZone(zoneUnitId: number): Promise<ZoneUnit | null>;
  findAnalysis(analysisId: number): Promise<AnalysisWithZone | null>;
  /** Inserts the rows in one statement; returns their analysis_ids in row order. */
  insertAnalyses(rows: NewSuitabilityAnalysis[]): Promise<number[]>;
  criteriaCount(): Promise<number>;
  /** Writes all the updates together or none of them; sets updated_at. */
  updateCriteriaWeights(updates: CriterionWeightUpdate[], updatedAt: string): Promise<void>;
}

type Result = { data: unknown; error: { message: string } | null; count?: number | null };

function unwrap<T>(result: Result): T {
  if (result.error) {
    throw new Error(result.error.message);
  }

  return result.data as T;
}

type LatestEmbed = { suitability_analyses?: LatestAnalysis[] | null };

/** What the analyses insert returns per row. */
export type InsertedAnalysis = { analysis_id: number; zone_unit_id: number };

/**
 * The new analysis_ids in the order of the inserted rows, matched by zone_unit_id (unique within one
 * calculate or nlp run).
 */
export function analysisIdsInRowOrder(rows: NewSuitabilityAnalysis[], inserted: InsertedAnalysis[]): number[] {
  const idByZone = new Map(inserted.map((row) => [Number(row.zone_unit_id), Number(row.analysis_id)]));

  return rows.map((row) => {
    const id = idByZone.get(Number(row.zone_unit_id));
    if (id === undefined) {
      throw new Error(`The insert returned no analysis for zone unit ${row.zone_unit_id}.`);
    }

    return id;
  });
}

/** The upsert payload of a weight update: each full criterion row with its new weights and updated_at. */
export function criteriaUpsertRows(updates: CriterionWeightUpdate[], updatedAt: string): Record<string, unknown>[] {
  return updates.map(({ criterion, values }) => ({ ...criterion, ...values, updated_at: updatedAt }));
}

export function createSupabaseSuitabilityStore(client: SupabaseClient): SuitabilityStore {
  return {
    async zonesWithLatestAnalysis() {
      const rows = unwrap<(ZoneUnit & LatestEmbed)[]>(
        await client
          .from("zone_units")
          .select("*, suitability_analyses(analysis_id, analysis_type, total_score, suitability_level, date_created)")
          .order("unit_name")
          .order("analysis_id", { referencedTable: "suitability_analyses", ascending: false })
          .limit(1, { referencedTable: "suitability_analyses" }),
      );

      return (rows ?? []).map(({ suitability_analyses: analyses, ...zone }) => ({ ...zone, latest_analysis: analyses?.[0] ?? null }));
    },

    async zonesByName() {
      return unwrap<ZoneUnit[]>(await client.from("zone_units").select("*").order("unit_name")) ?? [];
    },

    async findZone(zoneUnitId) {
      return unwrap<ZoneUnit | null>(await client.from("zone_units").select("*").eq("zone_unit_id", zoneUnitId).maybeSingle());
    },

    async findAnalysis(analysisId) {
      const row = unwrap<(SuitabilityAnalysis & { zone_units: AnalysisZone | null }) | null>(
        await client.from("suitability_analyses").select("*, zone_units(zone_unit_id, unit_name, unit_type)").eq("analysis_id", analysisId).maybeSingle(),
      );
      if (!row) {
        return null;
      }
      const { zone_units: zone, ...analysis } = row;

      return { ...analysis, zone_unit: zone };
    },

    async insertAnalyses(rows) {
      if (rows.length === 0) {
        return [];
      }
      const inserted = unwrap<InsertedAnalysis[]>(await client.from("suitability_analyses").insert(rows).select("analysis_id, zone_unit_id"));

      return analysisIdsInRowOrder(rows, inserted);
    },

    async criteriaCount() {
      const result = await client.from("suitability_criteria").select("*", { count: "exact", head: true });
      unwrap(result);

      return result.count ?? 0;
    },

    async updateCriteriaWeights(updates, updatedAt) {
      if (updates.length === 0) {
        return;
      }
      // One upsert of the full rows is one statement, so the weights of a column change together or not at
      // all (Laravel wraps its per-row updates in DB::transaction).
      // Known limit: the upsert rewrites every column from the criteria() snapshot the caller read, so an
      // edit to another column that lands between that read and this write is reverted. Laravel updated
      // only the weight columns inside a transaction; doing that here would need an RPC in supabase/*.
      unwrap(await client.from("suitability_criteria").upsert(criteriaUpsertRows(updates, updatedAt), { onConflict: "criteria_id" }));
    },
  };
}
