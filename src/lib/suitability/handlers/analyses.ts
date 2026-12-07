/** Port of SuitabilityController calculate and fromNlp (staff runs that store suitability analyses). */
import { decimalString, phpRound, phpTrim } from "@/lib/core/php";
import type { SuitabilityResult } from "@/lib/core/suitability-score";
import { AnalysisTypeDetector, asciiLower } from "../analysis-type-detector";
import type { NewSuitabilityAnalysis } from "../store";
import { validate, type Input } from "../validation";
import {
  ANALYSIS_TYPE_RULE,
  constraintJson,
  notFound,
  num,
  ok,
  outsideStudyArea,
  phpObject,
  services,
  timestamp,
  zoneExists,
  type ApiResult,
  type SuitabilityContext,
} from "./shared";

type RankedOrNot = SuitabilityResult & { rank?: number };

function analysisRow(result: SuitabilityResult, userId: string | null, timestamp: string): NewSuitabilityAnalysis {
  const { zone, scores } = result;

  return {
    zone_unit_id: Number(zone.zone_unit_id),
    user_id: userId,
    analysis_type: result.analysis_type,
    use_subtype: result.use_subtype,
    flood_score: scores.flood,
    slope_score: scores.slope,
    soil_score: scores.soil,
    population_score: scores.population,
    saturation_score: scores.saturation,
    liquefaction_score: scores.liquefaction,
    total_score: result.total_score,
    suitability_level: result.suitability_level,
    criteria_breakdown: result.criteria_breakdown,
    applied_weights: result.applied_weights,
    created_at: timestamp,
    updated_at: timestamp,
  };
}

function formatResult(result: RankedOrNot, analysisId: number) {
  const { zone } = result;

  return {
    analysis_id: analysisId,
    rank: result.rank ?? null,
    zone_unit_id: zone.zone_unit_id,
    unit_name: zone.unit_name,
    unit_type: zone.unit_type,
    settlement_tier: zone.settlement_tier,
    analysis_type: result.analysis_type,
    use_subtype: result.use_subtype,
    scores: result.scores,
    total_score: result.total_score,
    total_pct: result.total_pct,
    suitability_level: result.suitability_level,
    criteria_breakdown: phpObject(result.criteria_breakdown),
    applied_weights: phpObject(result.applied_weights),
    constraint: constraintJson(result.constraint),
  };
}

/** POST /api/suitability/calculate. Body: { analysis_type, zone_unit_id? (null = all zones), use_subtype? } */
export async function calculate(ctx: SuitabilityContext, input: Input): Promise<ApiResult> {
  const failed = await validate(
    input,
    {
      analysis_type: ["required", ANALYSIS_TYPE_RULE],
      zone_unit_id: ["nullable", "integer", "exists"],
      use_subtype: ["nullable", "string", "max:100"],
    },
    { exists: { zone_unit_id: zoneExists(ctx) } },
  );
  if (failed) {
    return { status: 422, body: failed };
  }

  const type = input.analysis_type as string;
  const subtype = (input.use_subtype as string | null | undefined) ?? null;
  const userId = ctx.userId ?? null;
  const { studyArea, scorer } = services(ctx);
  const now = timestamp(ctx);

  // PHP empty(): null, 0 and "0" mean "all zones"
  if (input.zone_unit_id != null && Number(input.zone_unit_id) !== 0) {
    const zone = await ctx.store.findZone(Number(input.zone_unit_id));
    if (!zone) {
      return notFound("ZoneUnit", input.zone_unit_id);
    }
    if (!(await studyArea.includes(type, Number(zone.zone_unit_id)))) {
      return outsideStudyArea(studyArea, zone.unit_name);
    }

    const result = await scorer.calculate(zone, type, subtype);
    const [analysisId] = await ctx.store.insertAnalyses([analysisRow(result, userId, now)]);

    return ok({ data: formatResult(result, analysisId), message: "Analysis complete." });
  }

  // All zones
  const results = await scorer.calculateAll(type, subtype);
  const ids = await ctx.store.insertAnalyses(results.map((r) => analysisRow(r, userId, now)));

  return ok({
    data: results.map((r, i) => formatResult(r, ids[i])),
    count: results.length,
    message: `Analysis complete for all ${results.length} zone units.`,
  });
}

const SUBTYPES = [
  "grocery", "supermarket", "mall", "hospital", "clinic", "school",
  "warehouse", "factory", "subdivision", "condominium", "resort",
  "restaurant", "hotel", "farm", "plantation", "nursery",
];

function extractSubtype(query: string): string | null {
  const q = asciiLower(query);

  return SUBTYPES.find((sub) => q.includes(sub)) ?? null;
}

function buildExplanation(result: SuitabilityResult, useSubtype: string): string {
  const { zone, scores } = result;
  const pct = result.total_pct;
  const level = result.suitability_level;

  let explanation = `${zone.unit_name} scores ${num(pct)}% — ${level}. `;

  // Constraints (CLUP sieve)
  const constraint = result.constraint;
  if (constraint !== null && constraint.excluded) {
    const main = Object.keys(constraint.reasons)[0] ?? "";

    return `${explanation}Excluded by development constraints: only ${num(phpRound(constraint.available_share * 100, 1))}% of its zoned land is available (mainly ${main}).`;
  }
  if (constraint !== null) {
    explanation += `About ${num(constraint.available_area_ha)} ha is free of development constraints. `;
  }

  // Flood
  if (scores.flood >= 0.8) {
    explanation += "Low flood risk. ";
  } else if (scores.flood < 0.5) {
    explanation += "Warning: significant flood susceptibility. ";
  }

  // Liquefaction
  if (scores.liquefaction < 0.5) {
    explanation += "High liquefaction exposure — structural reinforcement required. ";
  }

  // Population / demand
  if (scores.population >= 0.6) {
    explanation += `High population density (${decimalString(zone.population_density, 2)} p/ha) supports ${useSubtype} demand. `;
  } else if (scores.population < 0.2) {
    explanation += "Low population density — limited immediate demand. ";
  }

  // Market saturation
  if (scores.saturation >= 0.7) {
    explanation += "Low market saturation — good commercial opportunity. ";
  } else if (scores.saturation < 0.3) {
    explanation += "High existing commercial density — competitive market. ";
  }

  // Slope
  if (zone.dominant_slope_class === "0-8") {
    explanation += "Flat terrain, ideal for construction. ";
  } else if (zone.dominant_slope_class === "30-50" || zone.dominant_slope_class === "50+") {
    explanation += "Steep terrain increases development cost. ";
  }

  // Soil
  if (scores.soil >= 0.85) {
    explanation += `Excellent soil (${zone.dominant_soil_type ?? ""}). `;
  } else if (scores.soil < 0.65) {
    explanation += `Soil type (${zone.dominant_soil_type ?? ""}) may require conditioning. `;
  }

  // Settlement tier
  const tiers: Record<string, string> = {
    CBD: "Located in the central business district.",
    Minor_Growth: "Designated minor growth center.",
    Emerging: "Emerging growth area with development potential.",
    Satellite: "Satellite barangay — infrastructure access may vary.",
  };
  explanation += Object.hasOwn(tiers, zone.settlement_tier) ? tiers[zone.settlement_tier] : "";

  return phpTrim(explanation);
}

/** POST /api/suitability/nlp. Body: { query: "best place for a grocery store" } */
export async function fromNlp(ctx: SuitabilityContext, input: Input): Promise<ApiResult> {
  const failed = await validate(input, { query: ["required", "string", "max:500"] });
  if (failed) {
    return { status: 422, body: failed };
  }

  const query = input.query as string;
  const type = new AnalysisTypeDetector().detect(query);
  const useSubtype = extractSubtype(query);
  const { scorer } = services(ctx);

  const top5 = (await scorer.calculateAll(type, useSubtype)).slice(0, 5);
  const ids = await ctx.store.insertAnalyses(top5.map((r) => analysisRow(r, ctx.userId ?? null, timestamp(ctx))));

  return ok({
    query,
    detected_type: type,
    use_subtype: useSubtype,
    top_results: top5.map((result, index) => ({
      ...formatResult(result, ids[index]),
      explanation: buildExplanation(result, useSubtype ?? result.analysis_type),
    })),
  });
}
