/**
 * Port of App\Services\AhpService: AHP priority vector (principal eigenvector, by power iteration) and
 * Saaty's consistency metrics from a full n×n pairwise comparison matrix.
 */
import { phpRound, toFloat } from "@/lib/core/php";

/** PHP InvalidArgumentException from AhpService; AhpController turns it into a 422 `{ message }`. */
export class AhpInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AhpInputError";
  }
}

export type AhpResult = {
  n: number;
  weights: number[];
  lambda_max: number;
  ci: number;
  cr: number;
  cr_pct: number;
  valid: boolean;
};

/** A PHP array as JSON gives it: a list, or an object with keys. */
export type PhpArray<T> = T[] | Record<string, T>;

/** Saaty's Random Consistency Index for n = 0..10. */
const RI = [0, 0, 0, 0.58, 0.9, 1.12, 1.24, 1.32, 1.41, 1.45, 1.49];

const MAX_ITERATIONS = 1000;

const TOLERANCE = 1e-12;

function entries<T>(value: PhpArray<T>): [string, T][] {
  return Array.isArray(value) ? value.map((item, index) => [String(index), item]) : Object.entries(value);
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function multiply(matrix: number[][], vector: number[]): number[] {
  return matrix.map((row) => sum(row.map((a, index) => a * vector[index])));
}

export class AhpService {
  /**
   * @throws AhpInputError if the matrix is not square, has non-positive values or is not reciprocal.
   */
  compute(input: PhpArray<PhpArray<unknown>>): AhpResult {
    const rows = entries(input);
    const n = rows.length;

    if (n < 2) {
      throw new AhpInputError("Matrix must be at least 2×2.");
    }

    for (const [i, row] of rows) {
      const values = entries(row);
      if (values.length !== n) {
        throw new AhpInputError(`Row ${i} length does not match matrix dimension ${n}.`);
      }
      for (const [j, value] of values) {
        if (toFloat(value) <= 0) {
          throw new AhpInputError(`Matrix value at [${i}][${j}] must be positive.`);
        }
      }
    }

    const matrix = rows.map(([, row]) => entries(row).map(([, value]) => toFloat(value)));

    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (Math.abs(matrix[i][j] * matrix[j][i] - 1) > 1e-6) {
          throw new AhpInputError(`Matrix is not reciprocal at [${i}][${j}].`);
        }
      }
    }

    // 1–2. Power iteration → principal eigenvector, normalized to sum 1 (weights)
    let weights: number[] = Array.from({ length: n }, () => 1 / n);
    for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
      let next = multiply(matrix, weights);
      const total = sum(next);
      next = next.map((value) => value / total);

      const delta = Math.max(...next.map((value, index) => Math.abs(value - weights[index])));
      weights = next;

      if (delta < TOLERANCE) {
        break;
      }
    }

    // 3. Weighted sum vector: A × w
    const weightedSums = multiply(matrix, weights);

    // 4. λmax = (1/n) × Σ (Aw)_i / w_i
    let lambdaMax = 0.0;
    weightedSums.forEach((value, index) => {
      lambdaMax += value / weights[index];
    });
    lambdaMax /= n;

    // 5. Consistency Index: CI = (λmax − n) / (n − 1)
    const ci = (lambdaMax - n) / (n - 1);

    // 6. Consistency Ratio: CR = CI / RI[n]
    if (n >= RI.length) {
      throw new AhpInputError("AHP supports at most 10 criteria (Saaty RI table).");
    }

    const cr = n > 2 ? ci / RI[n] : 0.0;

    return {
      n,
      weights,
      lambda_max: phpRound(lambdaMax, 4),
      ci: phpRound(ci, 4),
      cr: phpRound(cr, 4),
      cr_pct: phpRound(cr * 100, 2),
      valid: cr < 0.1,
    };
  }
}
