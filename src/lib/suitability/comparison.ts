/**
 * Port of App\Services\SuitabilityComparisonService. Compares four multi-criteria decision methods on the
 * same decision matrix, as a 2×2 design: weighting (AHP expert weights vs. EWM entropy weights) ×
 * aggregation (WLC weighted sum vs. TOPSIS closeness to the ideal solution).
 *
 * All methods use the 0-1 benefit-oriented criterion scores and the CLUP constraint (sieve) step from
 * SuitabilityScoreService, so differences come only from the weighting and aggregation. Only criteria
 * with an AHP weight > 0 for the analysis type are used, so every method judges the same criteria.
 */
import { phpRound } from "@/lib/core/php";
import { levelFor, type RankedSuitabilityResult, type SuitabilityScoreService } from "@/lib/core/suitability-score";

export const METHODS = {
  ahp_wlc: "AHP-WLC",
  ahp_topsis: "AHP-TOPSIS",
  ewm_wlc: "EWM-WLC",
  ewm_topsis: "EWM-TOPSIS",
} as const;

export type MethodKey = keyof typeof METHODS;

const METHOD_KEYS = Object.keys(METHODS) as MethodKey[];

/**
 * With fewer eligible barangays, entropy weights, TOPSIS closeness and rank correlation have no meaning
 * (one unit is always "ideal", two units always correlate ±1), so only AHP-WLC is reported.
 */
export const MIN_COMPARABLE_UNITS = 3;

/**
 * WLC scores are absolute, so they use the suitability classes; TOPSIS closeness is relative to the best
 * and worst unit in the set, so TOPSIS levels are rank quarters.
 */
export const LEVEL_BASIS: Readonly<Record<MethodKey, "score" | "rank">> = {
  ahp_wlc: "score",
  ahp_topsis: "rank",
  ewm_wlc: "score",
  ewm_topsis: "rank",
};

const EPSILON = 1e-12;

export type DecisionMatrix = {
  criteria: string[];
  eligible: RankedSuitabilityResult[];
  excluded: RankedSuitabilityResult[];
  matrix: number[][];
  ahp_weights: number[];
};

export type MethodResult = { score: number; rank: number; level: string };

export type ComparisonUnit = {
  zone_unit_id: number;
  unit_name: string;
  unit_type: string;
  excluded: boolean;
  available_area_ha: number | null;
  exclusion_reason: string | null;
  methods: Record<MethodKey, MethodResult | null> | null;
};

/** A PHP array of weights by criterion: `[]` when there are no criteria, as json_encode writes it. */
export type CriterionWeights = Record<string, number> | [];

export type Agreement = {
  eligible_units: number;
  spearman: Record<MethodKey, Record<MethodKey, number>> | null;
  top5_overlap: Record<MethodKey, number> | null;
  mean_rank_shift: Record<MethodKey, number> | null;
  level_agreement: Record<MethodKey, number> | null;
};

export type Comparison = {
  analysis_type: string;
  comparable: boolean;
  minimum_units: number;
  level_basis: typeof LEVEL_BASIS;
  criteria: string[];
  weights: { ahp: CriterionWeights; ewm: CriterionWeights | null };
  units: ComparisonUnit[];
  agreement: Agreement;
};

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function column(matrix: number[][], index: number): number[] {
  return matrix.map((row) => row[index]);
}

/** PHP <=> on two numbers. */
function spaceship(a: number, b: number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export class SuitabilityComparisonService {
  static readonly METHODS = METHODS;

  static readonly MIN_COMPARABLE_UNITS = MIN_COMPARABLE_UNITS;

  static readonly LEVEL_BASIS = LEVEL_BASIS;

  constructor(private readonly scorer: SuitabilityScoreService) {}

  async compare(analysisType: string): Promise<Comparison> {
    const { criteria, eligible, excluded, matrix, ahp_weights: ahpWeights } = await this.decisionMatrix(analysisType);

    const count = matrix.length;
    const comparable = count >= MIN_COMPARABLE_UNITS;
    const ewmWeights = comparable ? this.entropyWeights(matrix) : null;

    // Below the minimum only AHP-WLC is computed; the other methods are reported as not comparable
    const scores: Partial<Record<MethodKey, number[]>> = { ahp_wlc: this.wlc(matrix, ahpWeights) };
    if (comparable && ewmWeights) {
      scores.ahp_topsis = this.topsis(matrix, ahpWeights);
      scores.ewm_wlc = this.wlc(matrix, ewmWeights);
      scores.ewm_topsis = this.topsis(matrix, ewmWeights);
    }
    const ranks: Partial<Record<MethodKey, number[]>> = Object.fromEntries(
      Object.entries(scores).map(([key, values]) => [key, this.ranks(values)]),
    );

    const units: ComparisonUnit[] = eligible.map((result, i) => {
      const methods = Object.fromEntries(
        METHOD_KEYS.map((key) => {
          const methodScores = scores[key];
          const methodRanks = ranks[key];

          return [
            key,
            methodScores && methodRanks
              ? { score: phpRound(methodScores[i], 4), rank: methodRanks[i], level: this.level(key, methodScores[i], methodRanks[i], count) }
              : null,
          ];
        }),
      ) as Record<MethodKey, MethodResult | null>;

      return this.unitRow(result, false, methods);
    });

    for (const result of excluded) {
      units.push(this.unitRow(result, true, null));
    }

    // PHP usort is stable: excluded last, then by AHP-WLC rank (excluded units count as rank 0)
    units.sort((a, b) => spaceship(Number(a.excluded), Number(b.excluded)) || spaceship(a.methods?.ahp_wlc?.rank ?? 0, b.methods?.ahp_wlc?.rank ?? 0));

    const rounded = (weights: number[]): CriterionWeights =>
      criteria.length === 0 ? [] : Object.fromEntries(criteria.map((name, index) => [name, phpRound(weights[index], 4)]));

    return {
      analysis_type: analysisType,
      comparable,
      minimum_units: MIN_COMPARABLE_UNITS,
      level_basis: LEVEL_BASIS,
      criteria,
      weights: {
        ahp: rounded(ahpWeights),
        ewm: ewmWeights === null ? null : rounded(ewmWeights),
      },
      units,
      agreement: comparable
        ? this.agreement(scores as Record<MethodKey, number[]>, ranks as Record<MethodKey, number[]>, count)
        : { eligible_units: count, spearman: null, top5_overlap: null, mean_rank_shift: null, level_agreement: null },
    };
  }

  /** Rank quarter of a unit among $count units (1 = best): the level used for TOPSIS closeness. */
  rankQuarter(rank: number, count: number): string {
    const position = (rank - 1) / Math.max(1, count);

    if (position < 0.25) {
      return "Top quarter";
    }
    if (position < 0.5) {
      return "Second quarter";
    }
    if (position < 0.75) {
      return "Third quarter";
    }

    return "Bottom quarter";
  }

  private level(method: MethodKey, score: number, rank: number, count: number): string {
    return LEVEL_BASIS[method] === "rank" ? this.rankQuarter(rank, count) : this.classify(score);
  }

  /**
   * Criterion scores of the units that pass the constraint step, for the criteria with an AHP weight > 0
   * for this analysis type, plus the normalized AHP weights.
   */
  async decisionMatrix(analysisType: string): Promise<DecisionMatrix> {
    const results = await this.scorer.calculateAll(analysisType);

    const first = results[0];
    const breakdown = first?.criteria_breakdown ?? {};
    const criteria = Object.keys(breakdown).filter((name) => breakdown[name].weight > 0);

    const eligible = results.filter((r) => !(r.constraint?.excluded ?? false));
    const excluded = results.filter((r) => r.constraint?.excluded ?? false);

    const matrix = eligible.map((r) => criteria.map((name) => r.criteria_breakdown[name].score));

    return {
      criteria,
      eligible,
      excluded,
      matrix,
      ahp_weights: this.normalize(criteria.map((name) => breakdown[name].weight)),
    };
  }

  /** Entropy Weight Method: criteria whose scores vary more across units get more weight. */
  entropyWeights(matrix: number[][]): number[] {
    const m = matrix.length;
    if (m < 2) {
      throw new Error("EWM needs at least two alternatives.");
    }

    const n = matrix[0].length;
    const k = 1 / Math.log(m);
    const divergence: number[] = [];

    for (let j = 0; j < n; j++) {
      const values = column(matrix, j);
      const total = sum(values);

      if (total <= EPSILON) {
        divergence[j] = 0.0;

        continue;
      }

      let entropy = 0.0;
      for (const value of values) {
        const p = value / total;
        if (p > 0) {
          entropy -= p * Math.log(p);
        }
      }
      divergence[j] = Math.max(0.0, 1 - k * entropy);
    }

    const total = sum(divergence);

    return total > EPSILON ? divergence.map((d) => d / total) : Array.from({ length: n }, () => 1 / n);
  }

  /** Weighted linear combination (simple additive weighting). */
  wlc(matrix: number[][], weights: number[]): number[] {
    return matrix.map((row) => sum(row.map((x, index) => x * weights[index])));
  }

  /**
   * TOPSIS with vector normalization; all criteria are benefit criteria (higher = better).
   * Returns the relative closeness to the ideal solution (0-1) for each alternative.
   */
  topsis(matrix: number[][], weights: number[]): number[] {
    if (matrix.length === 0) {
      return [];
    }

    const n = weights.length;
    const norms: number[] = [];
    for (let j = 0; j < n; j++) {
      norms[j] = Math.sqrt(sum(column(matrix, j).map((x) => x * x)));
    }

    const weighted = matrix.map((row) => row.map((x, j) => (norms[j] > EPSILON ? (weights[j] * x) / norms[j] : 0.0)));

    const best: number[] = [];
    const worst: number[] = [];
    for (let j = 0; j < n; j++) {
      const values = column(weighted, j);
      best[j] = Math.max(...values);
      worst[j] = Math.min(...values);
    }

    return weighted.map((row) => {
      const toBest = Math.sqrt(sum(row.map((v, j) => (v - best[j]) ** 2)));
      const toWorst = Math.sqrt(sum(row.map((v, j) => (v - worst[j]) ** 2)));

      return toBest + toWorst > EPSILON ? toWorst / (toBest + toWorst) : 1.0;
    });
  }

  /** Spearman rank correlation (Pearson correlation of average ranks, so ties are handled). */
  spearman(a: number[], b: number[]): number {
    const ra = this.ranks(a, true);
    const rb = this.ranks(b, true);
    const n = ra.length;
    if (n < 2) {
      return 1.0;
    }

    const meanA = sum(ra) / n;
    const meanB = sum(rb) / n;
    let cov = 0.0;
    let varA = 0.0;
    let varB = 0.0;
    for (let i = 0; i < n; i++) {
      cov += (ra[i] - meanA) * (rb[i] - meanB);
      varA += (ra[i] - meanA) ** 2;
      varB += (rb[i] - meanB) ** 2;
    }

    return varA > 0 && varB > 0 ? cov / Math.sqrt(varA * varB) : 1.0;
  }

  /**
   * Rank by descending score (1 = best). Ties (within 1e-9) get the same competition rank, or the average
   * rank when `average` is true. Returned in the input order.
   */
  ranks(scores: number[], average = false): number[] {
    // PHP arsort(): descending, stable for equal scores
    const order = scores.map((score, index) => ({ score, index })).sort((x, y) => spaceship(y.score, x.score));
    const ranks: number[] = new Array(scores.length);
    let position = 0;

    while (position < order.length) {
      let end = position;
      while (end + 1 < order.length && Math.abs(order[end + 1].score - order[position].score) < 1e-9) {
        end++;
      }
      const rank = average ? (position + end) / 2 + 1 : position + 1;
      for (let i = position; i <= end; i++) {
        ranks[order[i].index] = rank;
      }
      position = end + 1;
    }

    return ranks;
  }

  private agreement(scores: Record<MethodKey, number[]>, ranks: Record<MethodKey, number[]>, eligibleCount: number): Agreement {
    const spearman = Object.fromEntries(
      METHOD_KEYS.map((a) => [a, Object.fromEntries(METHOD_KEYS.map((b) => [b, phpRound(this.spearman(scores[a], scores[b]), 3)]))]),
    ) as Record<MethodKey, Record<MethodKey, number>>;

    const topOf = (key: MethodKey) => ranks[key].flatMap((rank, index) => (rank <= 5 ? [index] : []));
    const baseTop = topOf("ahp_wlc");

    // Levels are compared on the method's own basis: suitability class for WLC, rank quarter for TOPSIS
    // (AHP-WLC's rank quarter is the baseline then), never a TOPSIS closeness against WLC classes
    const levelsOf = (key: MethodKey, basis: "score" | "rank") =>
      scores[key].map((score, index) => (basis === "rank" ? this.rankQuarter(ranks[key][index], eligibleCount) : this.classify(score)));

    const overlap = {} as Record<MethodKey, number>;
    const shift = {} as Record<MethodKey, number>;
    const levels = {} as Record<MethodKey, number>;
    for (const key of METHOD_KEYS) {
      const top = new Set(topOf(key));
      overlap[key] = baseTop.filter((index) => top.has(index)).length;
      shift[key] = eligibleCount > 0 ? phpRound(sum(ranks.ahp_wlc.map((rank, index) => Math.abs(rank - ranks[key][index]))) / eligibleCount, 2) : 0.0;
      const basis = LEVEL_BASIS[key];
      const base = levelsOf("ahp_wlc", basis);
      const same = levelsOf(key, basis).filter((level, index) => level === base[index]).length;
      levels[key] = eligibleCount > 0 ? phpRound((100 * same) / eligibleCount, 1) : 0.0;
    }

    return {
      eligible_units: eligibleCount,
      spearman,
      top5_overlap: overlap,
      mean_rank_shift: shift,
      level_agreement: levels,
    };
  }

  private unitRow(result: RankedSuitabilityResult, excluded: boolean, methods: Record<MethodKey, MethodResult | null> | null): ComparisonUnit {
    return {
      zone_unit_id: result.zone.zone_unit_id,
      unit_name: result.zone.unit_name,
      unit_type: result.zone.unit_type,
      excluded,
      available_area_ha: result.constraint?.available_area_ha ?? null,
      exclusion_reason: excluded ? (Object.keys(result.constraint?.reasons ?? {})[0] ?? null) : null,
      methods,
    };
  }

  private normalize(weights: number[]): number[] {
    const total = sum(weights);

    return total > 0 ? weights.map((w) => w / total) : weights;
  }

  classify(score: number): string {
    return levelFor(score);
  }
}
