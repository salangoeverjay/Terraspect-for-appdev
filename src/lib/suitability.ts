/**
 * Constraint-masked AHP weighted linear combination, ported from TerraSpec's SuitabilityScoreService.
 *   1. Constraint sieve: a barangay with under 5% usable land for the land use is Not Suitable (score 0).
 *   2. Weighted sum: S = Σ weightᵢ × scoreᵢ, with every criterion score already normalised to 0–1.
 *   3. Classes: ≥ 0.75 Highly, ≥ 0.50 Moderately, ≥ 0.25 Low, otherwise Not Suitable.
 */

export type SuitabilityLevel = "Highly Suitable" | "Moderately Suitable" | "Low Suitability" | "Not Suitable";

export const SUITABILITY_CLASSES: { level: SuitabilityLevel; min: number; color: string }[] = [
  { level: "Highly Suitable", min: 0.75, color: "#15803d" },
  { level: "Moderately Suitable", min: 0.5, color: "#84cc16" },
  { level: "Low Suitability", min: 0.25, color: "#f59e0b" },
  { level: "Not Suitable", min: 0, color: "#dc2626" },
];

export type CriterionInput = { criterionId: number; name: string; weight: number; score: number };

export type BreakdownRow = CriterionInput & { weighted: number };

export type SuitabilityResult = {
  score: number;
  percent: number;
  level: SuitabilityLevel;
  excluded: boolean;
  breakdown: BreakdownRow[];
};

/** Rounds half away from zero like PHP round(), with an epsilon nudge so 0.735 stays 0.735 and not 0.73499999. */
const round = (value: number, places: number) => {
  const factor = 10 ** places;
  return Math.sign(value) * Math.round(Math.abs(value) * factor * (1 + Number.EPSILON)) / factor;
};

/** Class of a 0–1 score. */
export function levelFor(score: number): SuitabilityLevel {
  return (SUITABILITY_CLASSES.find((c) => score >= c.min) ?? SUITABILITY_CLASSES[SUITABILITY_CLASSES.length - 1]).level;
}

export function colorFor(level: SuitabilityLevel): string {
  return SUITABILITY_CLASSES.find((c) => c.level === level)?.color ?? "#9ca3af";
}

/** Scores one barangay for one land use. */
export function scoreBarangay(criteria: CriterionInput[], excluded: boolean): SuitabilityResult {
  const breakdown = criteria.map((c) => ({ ...c, weighted: round(c.weight * c.score, 4) }));
  const total = round(Math.min(1, Math.max(0, criteria.reduce((sum, c) => sum + c.weight * c.score, 0))), 4);
  const score = excluded ? 0 : total;

  return {
    score,
    percent: round(score * 100, 1),
    level: excluded ? "Not Suitable" : levelFor(score),
    excluded,
    breakdown,
  };
}

/** Sum of a set of weights, rounded to avoid floating-point noise. */
export function weightTotal(weights: number[]): number {
  return round(weights.reduce((sum, w) => sum + w, 0), 4);
}

/** AHP weights for one land use must add up to 1.00. */
export function weightsAreValid(weights: number[]): boolean {
  return weights.every((w) => Number.isFinite(w) && w >= 0 && w <= 1) && weightTotal(weights) === 1;
}
