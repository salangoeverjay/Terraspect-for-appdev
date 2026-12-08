/** Port of SuitabilityController index, rankings, summary, breakdown and show (the public reads). */
import { decimalString, phpRound, toFloat } from "@/lib/core/php";
import { SUITABILITY_CONFIG } from "@/lib/core/suitability-config";
import { SuitabilityScoreService } from "@/lib/core/suitability-score";
import { ANALYSIS_TYPES } from "@/lib/core/types";
import { validate, type Input } from "../validation";
import {
  ANALYSIS_TYPE_RULE,
  constraintJson,
  laravelDate,
  notFound,
  ok,
  outsideStudyArea,
  phpObject,
  routeNotFound,
  services,
  studyAreaNote,
  zoneExists,
  type ApiResult,
  type SuitabilityContext,
} from "./shared";

/** GET /api/suitability: all zone units with their latest analysis score. */
export async function index(ctx: SuitabilityContext): Promise<ApiResult> {
  const zones = await ctx.store.zonesWithLatestAnalysis();

  return ok({
    data: zones.map((z) => ({
      zone_unit_id: z.zone_unit_id,
      unit_name: z.unit_name,
      unit_type: z.unit_type,
      settlement_tier: z.settlement_tier,
      total_area_ha: decimalString(z.total_area_ha, 2),
      population_2020: z.population_2020,
      population_density: decimalString(z.population_density, 2),
      saturation_index: decimalString(z.saturation_index, 4),
      dominant_soil_type: z.dominant_soil_type,
      dominant_slope_class: z.dominant_slope_class,
      land_capability_class: z.land_capability_class,
      latest_analysis: z.latest_analysis
        ? {
            analysis_type: z.latest_analysis.analysis_type,
            total_score: decimalString(z.latest_analysis.total_score, 4),
            suitability_level: z.latest_analysis.suitability_level,
            date_created: laravelDate(z.latest_analysis.date_created),
          }
        : null,
    })),
  });
}

/** GET /api/suitability/rankings?analysis_type=commercial */
export async function rankings(ctx: SuitabilityContext, input: Input): Promise<ApiResult> {
  const failed = await validate(input, { analysis_type: ["sometimes", ANALYSIS_TYPE_RULE] });
  if (failed) {
    return { status: 422, body: failed };
  }
  const type = (input.analysis_type as string | undefined) ?? "commercial";
  const { studyArea, scorer } = services(ctx);

  // Computed live from the current weights, so a weight change shows here at once
  const rows = (await scorer.calculateAll(type)).map((r) => ({
    rank: r.rank,
    zone_unit_id: r.zone.zone_unit_id,
    unit_name: r.zone.unit_name,
    unit_type: r.zone.unit_type,
    settlement_tier: r.zone.settlement_tier,
    population_density: decimalString(r.zone.population_density, 2),
    total_score: r.total_score,
    total_pct: r.total_pct,
    suitability_level: r.suitability_level,
    flood_score: r.scores.flood,
    slope_score: r.scores.slope,
    soil_score: r.scores.soil,
    liquefaction_score: r.scores.liquefaction,
    population_score: r.scores.population,
    saturation_score: r.scores.saturation,
    zoning_score: r.scores.zoning,
    applied_weights: r.applied_weights,
  }));

  // Collection::avg(): null for no rows, which round() and (float) read as 0
  const avg = rows.length > 0 ? rows.reduce((total, row) => total + row.total_score, 0) / rows.length : 0;

  return ok({
    analysis_type: type,
    count: rows.length,
    avg_score: phpRound(avg * 100, 1),
    avg_level: SuitabilityScoreService.levelFor(avg),
    // The class table, for averages the screen computes itself (a user's selection of barangays)
    classes: SUITABILITY_CONFIG.classes,
    study_area: await studyAreaNote(studyArea, type),
    data: rows,
  });
}

/**
 * GET /api/suitability/summary: live AHP-WLC result of every zone unit for every analysis type, from the
 * current weights (for map popups and the landing page).
 */
export async function summary(ctx: SuitabilityContext): Promise<ApiResult> {
  const { scorer } = services(ctx);
  const results = new Map<string, Map<number, { total_pct: number; suitability_level: string; rank: number }>>();
  for (const type of ANALYSIS_TYPES) {
    results.set(type, new Map((await scorer.calculateAll(type)).map((r) => [Number(r.zone.zone_unit_id), r])));
  }

  const zones = await ctx.store.zonesByName();

  return ok({
    data: zones.map((zone) => {
      const scores: Record<string, { pct: number; level: string; rank: number }> = {};
      for (const [type, byZone] of results) {
        const result = byZone.get(Number(zone.zone_unit_id));
        if (result) {
          scores[type] = { pct: result.total_pct, level: result.suitability_level, rank: result.rank };
        }
      }

      return {
        zone_unit_id: zone.zone_unit_id,
        unit_name: zone.unit_name,
        unit_type: zone.unit_type,
        scores: phpObject(scores),
      };
    }),
  });
}

/**
 * GET /api/suitability/breakdown?analysis_type=residential&zone_unit_id=3: how one barangay's AHP-WLC score
 * is built, criterion score × weight per criterion, plus the constraint step (computed live).
 */
export async function breakdown(ctx: SuitabilityContext, input: Input): Promise<ApiResult> {
  const failed = await validate(
    input,
    { analysis_type: ["required", ANALYSIS_TYPE_RULE], zone_unit_id: ["required", "integer", "exists"] },
    { exists: { zone_unit_id: zoneExists(ctx) } },
  );
  if (failed) {
    return { status: 422, body: failed };
  }
  const type = input.analysis_type as string;
  const zone = await ctx.store.findZone(Number(input.zone_unit_id));
  if (!zone) {
    return notFound("ZoneUnit", input.zone_unit_id);
  }

  const { studyArea, scorer } = services(ctx);
  if (!(await studyArea.includes(type, Number(zone.zone_unit_id)))) {
    return outsideStudyArea(studyArea, zone.unit_name);
  }

  const result = await scorer.calculate(zone, type);
  const criteria = Object.entries(result.criteria_breakdown).map(([criterion, entry]) => ({ criterion, ...entry }));

  return ok({
    data: {
      zone_unit_id: zone.zone_unit_id,
      unit_name: zone.unit_name,
      analysis_type: result.analysis_type,
      criteria,
      weighted_sum: phpRound(
        criteria.reduce((total, c) => total + c.weighted, 0),
        4,
      ),
      total_score: result.total_score,
      total_pct: result.total_pct,
      suitability_level: result.suitability_level,
      constraint: constraintJson(result.constraint),
    },
  });
}

/** GET /api/suitability/{id}: one stored analysis. `id` is the raw path segment. */
export async function show(ctx: SuitabilityContext, id: string, path: string): Promise<ApiResult> {
  if (!/^[0-9]+$/.test(id)) {
    return routeNotFound(path);
  }
  const analysisId = Number(id);
  const analysis = Number.isSafeInteger(analysisId) ? await ctx.store.findAnalysis(analysisId) : null;
  if (!analysis || !analysis.zone_unit) {
    return notFound("SuitabilityAnalysis", Number.isSafeInteger(analysisId) ? analysisId : id);
  }

  return ok({
    data: {
      analysis_id: analysis.analysis_id,
      zone: {
        zone_unit_id: analysis.zone_unit.zone_unit_id,
        unit_name: analysis.zone_unit.unit_name,
        unit_type: analysis.zone_unit.unit_type,
      },
      analysis_type: analysis.analysis_type,
      use_subtype: analysis.use_subtype,
      flood_score: decimalString(analysis.flood_score, 4),
      slope_score: decimalString(analysis.slope_score, 4),
      soil_score: decimalString(analysis.soil_score, 4),
      population_score: decimalString(analysis.population_score, 4),
      saturation_score: decimalString(analysis.saturation_score, 4),
      liquefaction_score: decimalString(analysis.liquefaction_score, 4),
      total_score: decimalString(analysis.total_score, 4),
      total_pct: phpRound(toFloat(decimalString(analysis.total_score, 4)) * 100, 1),
      suitability_level: analysis.suitability_level,
      criteria_breakdown: analysis.criteria_breakdown,
      applied_weights: analysis.applied_weights,
      date_created: laravelDate(analysis.date_created),
    },
  });
}
