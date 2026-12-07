/**
 * Port of App\Services\SuitabilitySensitivityService: one-at-a-time weight sensitivity analysis for AHP-WLC.
 *
 * Each criterion weight is moved by ±10% and ±20% (relative), the other weights are rescaled
 * proportionally so they still sum to 1, and the units passing the constraint step are rescored. Reports
 * how much usable area and how many units change suitability class, plus how far the ranking moves.
 * Under ~5% of area changing class is the usual threshold for calling the result robust to that weight.
 */
import { phpRound, toFloat } from "@/lib/core/php";
import { MIN_COMPARABLE_UNITS, type SuitabilityComparisonService } from "./comparison";

export const STEPS = [-0.2, -0.1, 0.1, 0.2] as const;

export const ROBUST_AREA_PCT = 5.0;

export type SensitivityCell = {
  step: number;
  weight: number;
  units_changed: number;
  area_changed_ha: number;
  area_changed_pct: number;
  spearman: number | null;
  top5_overlap: number;
  changed_units: string[];
};

export type SensitivityRow = {
  criterion: string;
  base_weight: number;
  max_area_changed_pct: number;
  results: SensitivityCell[];
};

export type SensitivityAnalysis = {
  analysis_type: string;
  eligible_units: number;
  total_area_ha: number;
  steps: number[];
  criteria: SensitivityRow[];
  max_area_changed_pct: number;
  max_area_changed_pct_at_10: number;
  rank_comparable: boolean;
  min_spearman: number | null;
  most_sensitive: string | null;
  robust: boolean;
  robust_at_10: boolean;
};

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** PHP max(): the first of the largest values. */
function phpMax(values: number[]): number {
  return values.reduce((best, value) => (value > best ? value : best));
}

export class SuitabilitySensitivityService {
  static readonly STEPS = STEPS;

  static readonly ROBUST_AREA_PCT = ROBUST_AREA_PCT;

  constructor(private readonly comparison: SuitabilityComparisonService) {}

  async analyze(analysisType: string): Promise<SensitivityAnalysis> {
    const { criteria, eligible, matrix, ahp_weights: weights } = await this.comparison.decisionMatrix(analysisType);

    const areas = eligible.map((r) => toFloat(r.constraint?.available_area_ha ?? r.zone.total_area_ha));
    const totalArea = sum(areas);

    const baseScores = this.comparison.wlc(matrix, weights);
    const baseLevels = baseScores.map((score) => this.comparison.classify(score));
    const baseRanks = this.comparison.ranks(baseScores);
    const baseTop = this.topFive(baseRanks);
    // Rank correlation needs enough barangays; class changes by area stay meaningful for any number
    const comparable = matrix.length >= MIN_COMPARABLE_UNITS;

    const rows: SensitivityRow[] = criteria.map((name, index) => {
      const cells: SensitivityCell[] = STEPS.map((step) => {
        const perturbed = this.perturb(weights, index, step);
        const scores = this.comparison.wlc(matrix, perturbed);
        const ranks = this.comparison.ranks(scores);

        const changed = scores.flatMap((score, i) => (this.comparison.classify(score) !== baseLevels[i] ? [i] : []));
        const changedArea = sum(changed.map((i) => areas[i]));
        const top = new Set(this.topFive(ranks));

        return {
          step,
          weight: phpRound(perturbed[index], 4),
          units_changed: changed.length,
          area_changed_ha: phpRound(changedArea, 2),
          area_changed_pct: totalArea > 0 ? phpRound((100 * changedArea) / totalArea, 1) : 0.0,
          spearman: comparable ? phpRound(this.comparison.spearman(baseScores, scores), 3) : null,
          top5_overlap: baseTop.filter((i) => top.has(i)).length,
          changed_units: changed.map((i) => eligible[i].zone.unit_name),
        };
      });

      return {
        criterion: name,
        base_weight: phpRound(weights[index], 4),
        max_area_changed_pct: phpMax(cells.map((cell) => cell.area_changed_pct)),
        results: cells,
      };
    });

    const maxArea = rows.length === 0 ? 0.0 : phpMax(rows.map((row) => row.max_area_changed_pct));
    let maxAreaAtTen = 0.0;
    for (const row of rows) {
      for (const cell of row.results) {
        if (Math.abs(cell.step) <= 0.1 + 1e-9) {
          maxAreaAtTen = Math.max(maxAreaAtTen, cell.area_changed_pct);
        }
      }
    }
    let mostSensitive: SensitivityRow | null = null;
    for (const row of rows) {
      if (mostSensitive === null || row.max_area_changed_pct > mostSensitive.max_area_changed_pct) {
        mostSensitive = row;
      }
    }

    const spearmans = rows.flatMap((row) => row.results.map((cell) => cell.spearman as number));

    return {
      analysis_type: analysisType,
      eligible_units: matrix.length,
      total_area_ha: phpRound(totalArea, 2),
      steps: [...STEPS],
      criteria: rows,
      max_area_changed_pct: maxArea,
      max_area_changed_pct_at_10: maxAreaAtTen,
      rank_comparable: comparable,
      min_spearman: !comparable || rows.length === 0 ? null : spearmans.reduce((low, value) => (value < low ? value : low)),
      most_sensitive: mostSensitive && mostSensitive.max_area_changed_pct > 0 ? mostSensitive.criterion : null,
      robust: maxArea < ROBUST_AREA_PCT,
      robust_at_10: maxAreaAtTen < ROBUST_AREA_PCT,
    };
  }

  /** Move one weight by a relative step and rescale the others so the weights still sum to 1. */
  perturb(weights: number[], index: number, step: number): number[] {
    const next = Math.min(1.0, Math.max(0.0, weights[index] * (1 + step)));
    const rest = 1.0 - weights[index];
    const scale = rest > 0 ? (1.0 - next) / rest : 0.0;

    return weights.map((w, i) => (i === index ? next : w * scale));
  }

  private topFive(ranks: number[]): number[] {
    return ranks.flatMap((rank, index) => (rank <= 5 ? [index] : []));
  }
}
