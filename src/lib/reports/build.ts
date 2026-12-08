// The data of a report (ReportController::generate's $data, which report.blade.php renders), and
// the archive. The print page renders the same data.
import { MangroveRecommendationService, type MangroveRecommendation, type MangroveSpeciesRow } from "@/lib/core/mangrove";
import { ReforestationStudyArea } from "@/lib/core/study-area";
import { SuitabilityScoreService, type BreakdownEntry, type CriterionScores } from "@/lib/core/suitability-score";
import type { CoreDataSource, EnvironmentalRestriction, ZoneHazardData, ZoneSoilData, ZoneUnit } from "@/lib/core/types";
import type { ReportsData } from "./data";
import { generatedAtLabel, reportCode } from "./format";
import type { ReportNarrator } from "./narrative";
import type { ReportRequest } from "./request";

export type ReportRanking = { unit_name: string; unit_type: string; total_pct: number; suitability_level: string; rank: number };

/** Everything report.blade.php reads, with Laravel's keys in Laravel's order. */
export type ReportData = {
  report_type: string;
  barangay: string;
  sections: string[];
  generated_at: string;
  report_id: string;
  zone: ZoneUnit | null;
  hazard: ZoneHazardData | null;
  soil: ZoneSoilData | null;
  restrictions: EnvironmentalRestriction[];
  scores?: CriterionScores;
  total_score?: number;
  total_pct?: number;
  suitability_level?: string;
  criteria_breakdown?: Record<string, BreakdownEntry>;
  applied_weights?: Record<string, number>;
  analysis_type?: string;
  mangrove?: MangroveRecommendation;
  species?: MangroveSpeciesRow[];
  ranking_scope?: string;
  rankings?: ReportRanking[];
  ai_narrative: string;
};

export type ReportDeps = {
  data: ReportsData;
  core: CoreDataSource;
  /** Null: no narrative (the print page rebuilding a report saved without one). */
  narrator: ReportNarrator | null;
};

/** A report that cannot be made: Laravel's abort(422, message). */
export class ReportRefused extends Error {}

const SCORED_TYPES = ["Suitability Summary", "Zone Compliance Check", "Environmental Clearance", "Hazard Assessment"];

/** The section names as a list (Laravel keeps whatever array was sent; only its values matter). */
export function sectionList(sections: unknown): string[] {
  if (Array.isArray(sections)) {
    return sections.map(String);
  }
  return typeof sections === "object" && sections !== null ? Object.values(sections).map(String) : [];
}

/**
 * Builds a validated request's report data at `now`, like ReportController::generate up to the PDF.
 * Throws ReportRefused for a barangay outside the reforestation study area.
 */
export async function buildReport(request: ReportRequest, deps: ReportDeps, now: Date): Promise<ReportData> {
  const type = request.type;
  const isComparative = type === "Comparative Analysis";
  const barangay = isComparative ? "" : (request.barangay ?? "");
  const sections = sectionList(request.sections);
  // Land use for the scores and rankings (commercial when not chosen)
  const landUse = request.land_use ?? "commercial";

  const studyArea = new ReforestationStudyArea(deps.core);
  const scorer = new SuitabilityScoreService(deps.core, studyArea);

  // Resolve zone unit (all types except Comparative need one)
  const zone = !isComparative && barangay ? await deps.data.zoneByName(barangay) : null;
  const relations = zone ? await deps.core.zoneRelations(zone.zone_unit_id) : null;

  const data: ReportData = {
    report_type: type,
    barangay,
    sections,
    generated_at: generatedAtLabel(now),
    report_id: reportCode(type, barangay, now),
    zone,
    hazard: relations?.hazard_data ?? null,
    soil: relations?.soil_data ?? null,
    restrictions: zone ? await deps.data.zoneRestrictions(zone.zone_unit_id) : [],
    ai_narrative: "",
  };

  // Reforestation is only assessed in the study area (barangays with verified sites)
  if (zone && type !== "Reforestation Plan" && !(await studyArea.includes(landUse, zone.zone_unit_id))) {
    throw new ReportRefused(`${zone.unit_name} is outside the reforestation study area. ${await studyArea.description()}`);
  }

  if (zone && relations && SCORED_TYPES.includes(type)) {
    const result = await scorer.calculate({ ...zone, ...relations }, landUse);
    data.scores = result.scores;
    data.total_score = result.total_score;
    data.total_pct = result.total_pct;
    data.suitability_level = result.suitability_level;
    data.criteria_breakdown = result.criteria_breakdown;
    data.applied_weights = result.applied_weights;
    data.analysis_type = landUse;
  }

  // Reforestation plans only for barangays with verified reforestation or mangrove sites
  if (type === "Reforestation Plan" && !(zone && (await studyArea.contains(zone.zone_unit_id)))) {
    throw new ReportRefused(`Reforestation plans are only available for the reforestation study area. ${await studyArea.description()}`);
  }

  if (type === "Reforestation Plan" && zone) {
    const mangrove = await new MangroveRecommendationService(deps.core).forZone(zone);
    data.mangrove = mangrove;
    data.species = mangrove.species;
  }

  if (isComparative) {
    const all = await scorer.calculateAll(landUse);
    data.analysis_type = landUse;
    data.ranking_scope = studyArea.appliesTo(landUse) ? await studyArea.description() : "All 40 barangays";
    data.rankings = all.map((r) => ({
      unit_name: r.zone.unit_name,
      unit_type: r.zone.unit_type,
      total_pct: r.total_pct,
      suitability_level: r.suitability_level,
      rank: r.rank,
    }));
  }

  // AI-generated narrative — gracefully falls back to '' on failure
  data.ai_narrative = deps.narrator ? await deps.narrator.generateNarrative(data) : "";

  // Same key order as Laravel's $data (ai_narrative last)
  const { ai_narrative, ...rest } = data;
  return { ...rest, ai_narrative };
}
