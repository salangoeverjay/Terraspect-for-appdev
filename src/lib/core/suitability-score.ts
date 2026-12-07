/**
 * Port of App\Services\SuitabilityScoreService: a constraint-masked AHP weighted linear combination.
 *   1. Remove land excluded for this analysis type (SUITABILITY_CONFIG, CLUP sieve).
 *   2. Score each criterion 0-1 and combine with the AHP weights stored in suitability_criteria.
 * Same constants, same order of floating-point operations and PHP rounding, so results equal Laravel's.
 */
import { phpRound, toFloat } from "./php";
import { ReforestationStudyArea } from "./study-area";
import { SUITABILITY_CONFIG, type ConstraintRules } from "./suitability-config";
import { resolveDataSource, type DataSourceInput } from "./supabase-data";
import type {
  AnalysisType,
  StudyAreaDataSource,
  SuitabilityCriterion,
  SuitabilityDataSource,
  SuitabilityLevel,
  ZoneRelations,
  ZoneUnit,
  ZoneWithData,
} from "./types";

/** Maximum population density in Panabo City (Gredu, 2020 census). */
export const MAX_POP_DENSITY = 14910.0;

export const SLOPE_SCORES: Readonly<Record<string, number>> = {
  "0-8": 1.0,
  "8-18": 0.8,
  "18-30": 0.5,
  "30-50": 0.1,
  "50+": 0.0,
};

export const SOIL_SCORES: Readonly<Record<string, number>> = {
  "Camasan Sandy Clay Loam": 0.9,
  "Cabangan Clay Loam": 0.85,
  "San Manuel Silty Clay Loam": 0.7,
  "Matina Clay Loam": 0.55,
};

export type CriterionScoreKey = "flood" | "slope" | "liquefaction" | "population" | "saturation" | "soil" | "zoning";

/** Maps criteria_name to the score key used internally. */
export const CRITERIA_SCORE_MAP: Readonly<Record<string, CriterionScoreKey>> = {
  "Flood Risk": "flood",
  "Slope Suitability": "slope",
  "Liquefaction Risk": "liquefaction",
  "Population Density": "population",
  "Market Saturation": "saturation",
  "Soil Suitability": "soil",
  "Zoning Compliance": "zoning",
};

/** Criterion scores 0-1, rounded to 4 decimals, in this key order. */
export type CriterionScores = Record<CriterionScoreKey, number>;

export type BreakdownEntry = { score: number; weight: number; weighted: number };

export type ConstraintSummary = {
  excluded: boolean;
  available_share: number;
  available_area_ha: number;
  constrained_ha: number;
  /** Constraint label → hectares (2 decimals), largest first. */
  reasons: Record<string, number>;
};

export type SuitabilityResult = {
  zone: ZoneWithData;
  analysis_type: string;
  use_subtype: string | null;
  scores: CriterionScores;
  total_score: number;
  total_pct: number;
  suitability_level: SuitabilityLevel | "Not Assessed";
  assessed: boolean;
  /** criteria_name → score, weight, weighted; in suitability_criteria order. */
  criteria_breakdown: Record<string, BreakdownEntry>;
  /** criteria_name → weight for this analysis type. */
  applied_weights: Record<string, number>;
  /** null when the barangay has no zoning data (no sieve was applied). */
  constraint: ConstraintSummary | null;
};

export type RankedSuitabilityResult = SuitabilityResult & { rank: number };

type ConstraintEvaluation = {
  excluded: boolean;
  zoned_area_ha: number;
  constrained_ha: number;
  available_zoned_ha: number;
  available_share: number;
  available_by_zone: Map<string, number>;
  reasons: Record<string, number>;
};

const WEIGHT_COLUMNS: Readonly<Record<AnalysisType, keyof SuitabilityCriterion>> = {
  commercial: "commercial_weight",
  residential: "residential_weight",
  industrial: "industrial_weight",
  agricultural: "agricultural_weight",
  reforestation: "reforestation_weight",
};

/** record[key] only when it is the record's own property, so names like "constructor" are unknown keys. */
function own<V>(record: Readonly<Record<string, V>>, key: string | null | undefined): V | undefined {
  return key != null && Object.hasOwn(record, key) ? record[key] : undefined;
}

/** SuitabilityCriteria::getWeightForType(): the land use's weight column, default_weight for any other type. */
export function weightForType(criterion: SuitabilityCriterion, analysisType: string): number {
  const column = own(WEIGHT_COLUMNS, analysisType) ?? "default_weight";

  return toFloat(criterion[column]);
}

/** Barangay total of a CLUP hazard table (sum of its classes); the zone unit area when the table has no area. */
function tableTotal(classes: unknown[], fallbackArea: number): number {
  const total = classes.reduce<number>((sum, value) => sum + toFloat(value), 0);

  return total > 0 ? total : fallbackArea;
}

function soilScore(zone: ZoneWithData): number {
  const soil = zone.soil_data;
  const areas: [string, number][] = soil
    ? [
        ["Cabangan Clay Loam", toFloat(soil.cabangan_clay_loam_ha)],
        ["Camasan Sandy Clay Loam", toFloat(soil.camasan_sandy_clay_loam_ha)],
        ["Matina Clay Loam", toFloat(soil.matina_clay_loam_ha)],
        ["San Manuel Silty Clay Loam", toFloat(soil.san_manuel_silty_clay_loam_ha)],
      ]
    : [];
  const total = areas.reduce((sum, [, ha]) => sum + ha, 0);

  if (total <= 0) {
    return own(SOIL_SCORES, zone.dominant_soil_type) ?? 0.5;
  }

  let weighted = 0.0;
  for (const [type, ha] of areas) {
    weighted += ha * SOIL_SCORES[type];
  }

  return weighted / total;
}

/**
 * Sieve step: remove zoned land excluded for this analysis type and land under the configured hazard
 * constraints. Flood and landslide parts of a zoning class are added (capped at the class area).
 */
function evaluateConstraints(zone: ZoneWithData, analysisType: string): ConstraintEvaluation | null {
  const rows = zone.zoning_data.filter((row) => row.zoning_code !== "NONE");
  if (rows.length === 0) {
    return null;
  }

  const rules: Partial<ConstraintRules> = own(SUITABILITY_CONFIG.constraints, analysisType) ?? {};
  const excludedZones = rules.zoning ?? [];
  const labels = SUITABILITY_CONFIG.constraint_labels;

  let zonedArea = 0.0;
  let constrained = 0.0;
  const availableByZone = new Map<string, number>();
  const reasons = new Map<string, number>();
  const addReason = (label: string, ha: number) => reasons.set(label, (reasons.get(label) ?? 0) + ha);

  for (const row of rows) {
    const code = row.zoning_code;
    const rowArea = toFloat(row.area_ha);
    zonedArea += rowArea;

    if (excludedZones.includes(code)) {
      constrained += rowArea;
      addReason(own(labels, code) ?? code, rowArea);

      continue;
    }

    const flood = rules.flood_very_high ? toFloat(row.flood_very_high_ha) : 0.0;
    const slide = rules.landslide_high ? toFloat(row.landslide_high_ha) : 0.0;
    const hazardHa = Math.min(rowArea, flood + slide);

    if (flood > 0) {
      addReason(labels.flood_very_high, flood);
    }
    if (slide > 0) {
      addReason(labels.landslide_high, slide);
    }

    constrained += hazardHa;
    availableByZone.set(code, (availableByZone.get(code) ?? 0) + rowArea - hazardHa);
  }

  const availableShare = zonedArea > 0 ? Math.max(0.0, 1 - constrained / zonedArea) : 0.0;
  // PHP arsort(): by value, largest first, ties keep their order
  const sortedReasons = [...reasons].sort((a, b) => b[1] - a[1]);

  return {
    excluded: availableShare < SUITABILITY_CONFIG.min_available_share,
    zoned_area_ha: zonedArea,
    constrained_ha: constrained,
    available_zoned_ha: [...availableByZone.values()].reduce((sum, ha) => sum + ha, 0),
    available_share: availableShare,
    available_by_zone: availableByZone,
    reasons: Object.fromEntries(sortedReasons.map(([label, ha]) => [label, phpRound(ha, 2)])),
  };
}

/** Area-weighted compatibility of the available zoning classes with the analysis type. */
function zoningCompliance(availableByZone: Map<string, number>, analysisType: string): number {
  const compatibility: Readonly<Record<string, number>> = own(SUITABILITY_CONFIG.zoning_compatibility, analysisType) ?? {};
  const entries = [...availableByZone];
  const total = entries.reduce((sum, [, ha]) => sum + ha, 0);

  if (total <= 0) {
    return 0.0;
  }

  let weighted = 0.0;
  for (const [code, ha] of entries) {
    weighted += ha * (own(compatibility, code) ?? 0.0);
  }

  return weighted / total;
}

/** Result for a barangay without CLUP hazard data: reported as not assessed instead of scored on guesses. */
function notAssessed(zone: ZoneWithData, analysisType: string, useSubtype: string | null, criteria: SuitabilityCriterion[]): SuitabilityResult {
  // Object.fromEntries: own properties even for a name like "__proto__"; a repeated name keeps its first position
  const weights: Record<string, number> = Object.fromEntries(criteria.map((c) => [c.criteria_name, weightForType(c, analysisType)]));
  const breakdown: Record<string, BreakdownEntry> = Object.fromEntries(
    Object.entries(weights).map(([name, weight]) => [name, { score: 0.0, weight, weighted: 0.0 }]),
  );
  const area = phpRound(toFloat(zone.total_area_ha), 2);

  return {
    zone,
    analysis_type: analysisType,
    use_subtype: useSubtype,
    scores: { flood: 0.0, slope: 0.0, liquefaction: 0.0, population: 0.0, saturation: 0.0, soil: 0.0, zoning: 0.0 },
    total_score: 0.0,
    total_pct: 0.0,
    suitability_level: "Not Assessed",
    assessed: false,
    criteria_breakdown: breakdown,
    applied_weights: weights,
    constraint: {
      excluded: true,
      available_share: 0.0,
      available_area_ha: 0.0,
      constrained_ha: area,
      reasons: { "No CLUP hazard data loaded": area },
    },
  };
}

/** Suitability class of a 0-1 score, from SUITABILITY_CONFIG.classes (the single source of the cut-offs). */
export function levelFor(score: number): SuitabilityLevel {
  for (const suitabilityClass of SUITABILITY_CONFIG.classes) {
    if (score >= suitabilityClass.min) {
      return suitabilityClass.level;
    }
  }

  return "Not Suitable";
}

/**
 * Scores one zone that already has its relations and the criteria loaded (no database access).
 * SuitabilityScoreService.calculate() without the loading.
 */
export function scoreZone(zone: ZoneWithData, analysisType: string, criteria: SuitabilityCriterion[], useSubtype: string | null = null): SuitabilityResult {
  const hazard = zone.hazard_data;
  const area = toFloat(zone.total_area_ha);

  if (hazard == null) {
    return notAssessed(zone, analysisType, useSubtype, criteria);
  }

  const constraint = evaluateConstraints(zone, analysisType);

  // 1. FLOOD: weighted flood area as a share of the barangay total in CLUP Table PF-19, inverted
  const floodTotal = tableTotal([hazard.flood_high_ha, hazard.flood_moderate_ha, hazard.flood_low_ha, hazard.flood_none_ha], area);
  const floodRaw =
    floodTotal > 0 ? (toFloat(hazard.flood_high_ha) * 1.0 + toFloat(hazard.flood_moderate_ha) * 0.5 + toFloat(hazard.flood_low_ha) * 0.2) / floodTotal : 0;
  const floodScore = Math.max(0.0, Math.min(1.0, 1 - floodRaw));

  // 2. SLOPE: lookup by dominant slope class
  const slopeScore = own(SLOPE_SCORES, zone.dominant_slope_class) ?? 0.5;

  // 3. LIQUEFACTION: weighted exposure as a share of the barangay total in CLUP Table PF-26, inverted
  const liqTotal = tableTotal([hazard.liquefaction_hsa_ha, hazard.liquefaction_msa_ha, hazard.liquefaction_lsa_ha, hazard.liquefaction_none_ha], area);
  const liqRaw =
    liqTotal > 0
      ? (toFloat(hazard.liquefaction_hsa_ha) * 1.0 + toFloat(hazard.liquefaction_msa_ha) * 0.5 + toFloat(hazard.liquefaction_lsa_ha) * 0.2) / liqTotal
      : 0;
  const liquefactionScore = Math.max(0.0, Math.min(1.0, 1 - liqRaw));

  // 4. POPULATION DENSITY: normalised against the city maximum
  const populationScore = Math.min(1.0, toFloat(zone.population_density) / MAX_POP_DENSITY);

  // 5. MARKET SATURATION: inverted (low saturation = high opportunity)
  const saturationScore = Math.max(0.0, 1.0 - toFloat(zone.saturation_index));

  // 6. SOIL: area-weighted over every soil type (CLUP Table PF-9); dominant soil type when no areas are recorded
  const soil = soilScore(zone);

  // 7. ZONING COMPLIANCE: share of the unconstrained zoned land whose zoning class permits this use;
  //    unit_type matrix as fallback
  const isUrban = zone.unit_type === "Urban";
  const capClass = zone.land_capability_class;
  let zoningScore: number;
  if (constraint !== null && constraint.available_zoned_ha > 0) {
    zoningScore = zoningCompliance(constraint.available_by_zone, analysisType);
  } else if (analysisType === "reforestation" && (capClass === "C" || capClass === "D")) {
    // Reforestation: favour degraded land (C/D = best fit)
    zoningScore = 1.0;
  } else if (analysisType === "reforestation") {
    zoningScore = 0.5;
  } else if (isUrban && (analysisType === "commercial" || analysisType === "residential")) {
    zoningScore = 1.0;
  } else if (isUrban && analysisType === "industrial") {
    zoningScore = 0.75;
  } else if (!isUrban && analysisType === "agricultural") {
    zoningScore = 1.0;
  } else if (!isUrban && analysisType === "commercial") {
    zoningScore = 0.5;
  } else {
    zoningScore = 0.6;
  }

  const scores: CriterionScores = {
    flood: phpRound(floodScore, 4),
    slope: phpRound(slopeScore, 4),
    liquefaction: phpRound(liquefactionScore, 4),
    population: phpRound(populationScore, 4),
    saturation: phpRound(saturationScore, 4),
    soil: phpRound(soil, 4),
    zoning: phpRound(zoningScore, 4),
  };

  // 8. APPLY WEIGHTS: from suitability_criteria, never hardcoded
  // Entries + Object.fromEntries: own properties even for a name like "__proto__"; a repeated name keeps
  // its first position with the last value, like a PHP array
  const weightEntries: [string, number][] = [];
  const breakdownEntries: [string, BreakdownEntry][] = [];
  let totalScore = 0.0;

  for (const criterion of criteria) {
    const weight = weightForType(criterion, analysisType);
    const scoreKey = own(CRITERIA_SCORE_MAP, criterion.criteria_name);
    const score = scoreKey ? (scores[scoreKey] ?? 0.0) : 0.0;
    const weighted = weight * score;

    weightEntries.push([criterion.criteria_name, weight]);
    breakdownEntries.push([criterion.criteria_name, { score: phpRound(score, 4), weight, weighted: phpRound(weighted, 4) }]);

    totalScore += weighted;
  }
  const appliedWeights: Record<string, number> = Object.fromEntries(weightEntries);
  const breakdown: Record<string, BreakdownEntry> = Object.fromEntries(breakdownEntries);

  totalScore = phpRound(Math.min(1.0, Math.max(0.0, totalScore)), 4);

  // 9. CLASSIFY: constrained units are Not Suitable regardless of score
  const isExcluded = constraint?.excluded ?? false;
  if (isExcluded) {
    totalScore = 0.0;
  }
  const level = isExcluded ? "Not Suitable" : levelFor(totalScore);

  return {
    zone,
    analysis_type: analysisType,
    use_subtype: useSubtype,
    scores,
    total_score: totalScore,
    total_pct: phpRound(totalScore * 100, 1),
    suitability_level: level,
    assessed: true,
    criteria_breakdown: breakdown,
    applied_weights: appliedWeights,
    constraint:
      constraint === null
        ? null
        : {
            excluded: isExcluded,
            available_share: phpRound(constraint.available_share, 4),
            available_area_ha: phpRound(constraint.available_share * area, 2),
            constrained_ha: phpRound(constraint.constrained_ha, 2),
            reasons: constraint.reasons,
          },
  };
}

function hasRelations(zone: ZoneUnit & Partial<ZoneRelations>): zone is ZoneWithData {
  return "hazard_data" in zone && "soil_data" in zone && "zoning_data" in zone;
}

export class SuitabilityScoreService {
  static readonly MAX_POP_DENSITY = MAX_POP_DENSITY;

  static readonly SLOPE_SCORES = SLOPE_SCORES;

  static readonly SOIL_SCORES = SOIL_SCORES;

  static readonly CRITERIA_SCORE_MAP = CRITERIA_SCORE_MAP;

  private readonly data: SuitabilityDataSource & StudyAreaDataSource;

  private readonly studyArea: ReforestationStudyArea;

  constructor(source: DataSourceInput<SuitabilityDataSource & StudyAreaDataSource>, studyArea?: ReforestationStudyArea) {
    this.data = resolveDataSource(source);
    this.studyArea = studyArea ?? new ReforestationStudyArea(this.data);
  }

  /** Suitability class of a 0-1 score. */
  static levelFor(score: number): SuitabilityLevel {
    return levelFor(score);
  }

  /**
   * Scores one zone for one analysis type. Loads the zone's hazard, soil and zoning relations when they
   * are missing, and the criteria when none are passed (calculateAll() passes them once for every zone).
   */
  async calculate(
    zone: ZoneUnit & Partial<ZoneRelations>,
    analysisType: string,
    useSubtype: string | null = null,
    criteria: SuitabilityCriterion[] | null = null,
  ): Promise<SuitabilityResult> {
    let loaded: ZoneWithData;
    if (hasRelations(zone)) {
      loaded = zone;
    } else {
      // Laravel loadMissing(): load the relations, keep the ones the zone already has
      const relations = await this.data.zoneRelations(Number(zone.zone_unit_id));
      loaded = {
        ...zone,
        hazard_data: "hazard_data" in zone ? (zone.hazard_data ?? null) : relations.hazard_data,
        soil_data: "soil_data" in zone ? (zone.soil_data ?? null) : relations.soil_data,
        zoning_data: "zoning_data" in zone ? (zone.zoning_data ?? []) : relations.zoning_data,
      };
    }

    return scoreZone(loaded, analysisType, criteria ?? (await this.data.criteria()), useSubtype);
  }

  /**
   * Every zone with hazard data (only the study area for reforestation), highest score first, with rank.
   * Ties are broken by zone_unit_id ascending (Ruling R8): Laravel leaves them in the table's physical
   * row order, which is undefined. Contract tests normalise ties with tests/helpers/normalize-ties.
   */
  async calculateAll(analysisType: string, useSubtype: string | null = null): Promise<RankedSuitabilityResult[]> {
    const zoneUnitIds = this.studyArea.appliesTo(analysisType) ? await this.studyArea.zoneIds() : undefined;
    const zones = await this.data.zonesWithData(zoneUnitIds ? { zoneUnitIds } : {});
    // Weights are read once per run, not once per barangay
    const criteria = await this.data.criteria();
    const results = zones.map((zone) => scoreZone(zone, analysisType, criteria, useSubtype));

    return results
      .sort((a, b) => b.total_score - a.total_score || Number(a.zone.zone_unit_id) - Number(b.zone.zone_unit_id))
      .map((result, index) => ({ ...result, rank: index + 1 }));
  }
}
