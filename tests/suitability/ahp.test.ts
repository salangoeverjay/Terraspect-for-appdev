import { describe, expect, it } from "vitest";
import { AhpInputError, AhpService } from "@/lib/suitability/ahp";

const ahp = new AhpService();

describe("AhpService.compute", () => {
  it("returns the principal eigenvector and zero inconsistency for a consistent matrix", () => {
    const result = ahp.compute([
      [1, 2, 4],
      [0.5, 1, 2],
      [0.25, 0.5, 1],
    ]);

    expect(Object.keys(result)).toEqual(["n", "weights", "lambda_max", "ci", "cr", "cr_pct", "valid"]);
    expect(result.n).toBe(3);
    expect(result.weights[0]).toBeCloseTo(4 / 7, 12);
    expect(result.weights[1]).toBeCloseTo(2 / 7, 12);
    expect(result.weights[2]).toBeCloseTo(1 / 7, 12);
    expect(result).toMatchObject({ lambda_max: 3, ci: 0, cr: 0, cr_pct: 0, valid: true });
  });

  it("reports Saaty's consistency ratio and flags CR >= 10% as invalid", () => {
    const result = ahp.compute([
      [1, 9, 1 / 9],
      [1 / 9, 1, 9],
      [9, 1 / 9, 1],
    ]);
    expect(result.valid).toBe(false);
    expect(result.cr).toBeGreaterThan(0.1);
    expect(result.cr_pct).toBe(Math.round(result.cr * 10000) / 100);
  });

  it("uses CR = 0 for a 2×2 matrix", () => {
    const result = ahp.compute([
      [1, 3],
      ["0.3333333", 1],
    ]);
    expect(result.cr).toBe(0);
    expect(result.valid).toBe(true);
  });

  it("rejects ragged, non-positive, non-reciprocal and oversized matrices with the PHP messages", () => {
    expect(() => ahp.compute([[1]])).toThrow(new AhpInputError("Matrix must be at least 2×2."));
    expect(() => ahp.compute([[1, 2], [0.5]])).toThrow("Row 1 length does not match matrix dimension 2.");
    expect(() => ahp.compute([[1, 0], [1, 1]])).toThrow("Matrix value at [0][1] must be positive.");
    expect(() => ahp.compute([[1, 2], [2, 1]])).toThrow("Matrix is not reciprocal at [0][1].");
    const ones = Array.from({ length: 11 }, () => Array.from({ length: 11 }, () => 1));
    expect(() => ahp.compute(ones)).toThrow("AHP supports at most 10 criteria (Saaty RI table).");
  });
});
