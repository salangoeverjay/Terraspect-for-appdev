// POST /api/admin/ahp/compute and /apply: results, validation, CR check and the weight writes (RLS on).
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { AhpService } from "@/lib/suitability/ahp";
import { ahpApply, ahpCompute, type SuitabilityContext } from "@/lib/suitability/controller";
import { sqlCoreData } from "../helpers/pglite";
import { ADMIN, PLANNER, sqlSuitabilityStore, VIEWER } from "./sql-store";

/** Registers the tests; `database` resolves to the seeded PGlite shared by tests/suitability/routes.test.ts. */
export function ahpRouteTests(database: () => Promise<PGlite>): void {
  let db: PGlite;
  const NOW = new Date("2026-12-08T01:02:03.000Z");

  beforeAll(async () => {
    db = await database();
  });

  const staff = (userId = ADMIN): SuitabilityContext => ({ core: sqlCoreData(db), store: sqlSuitabilityStore(db, userId), userId, now: () => NOW });

  /** A perfectly consistent pairwise matrix for these weights: a_ij = w_i / w_j. */
  const consistent = (weights: number[]) => weights.map((wi) => weights.map((wj) => wi / wj));

  const WEIGHTS = [0.3, 0.2, 0.1, 0.15, 0.1, 0.1, 0.05];

  /** The consistent matrix with two judgements reversed: CR far above 10%. */
  function inconsistent(): number[][] {
    const matrix = consistent(WEIGHTS);
    matrix[0][6] = 1 / 9;
    matrix[6][0] = 9;
    matrix[1][2] = 1 / 8;
    matrix[2][1] = 8;

    return matrix;
  }

  type CriterionRow = { criteria_id: number; default_weight: string; commercial_weight: string; residential_weight: string; updated_at: Date };

  async function criteriaRows(): Promise<CriterionRow[]> {
    return (await db.query<CriterionRow>("select * from suitability_criteria order by criteria_id")).rows;
  }

  describe("POST /api/admin/ahp/compute", () => {
    it("returns the AHP result without saving anything", async () => {
      const before = await criteriaRows();
      const result = await ahpCompute({ matrix: consistent([0.5, 0.3, 0.2]) });

      expect(result.status).toBe(200);
      expect(result.body).toStrictEqual(new AhpService().compute(consistent([0.5, 0.3, 0.2])));
      expect(result.body).toMatchObject({ n: 3, lambda_max: 3, ci: 0, cr: 0, cr_pct: 0, valid: true });
      expect(await criteriaRows()).toEqual(before);
    });

    it("validates the matrix like Laravel", async () => {
      expect(await ahpCompute({})).toStrictEqual({
        status: 422,
        body: { message: "The matrix field is required.", errors: { matrix: ["The matrix field is required."] } },
      });
      expect((await ahpCompute({ matrix: [[1, 2]] })).body).toStrictEqual({
        message: "The matrix field must have at least 2 items.",
        errors: { matrix: ["The matrix field must have at least 2 items."] },
      });
      expect((await ahpCompute({ matrix: [[1, "a"], [10, 1]] })).body).toStrictEqual({
        message: "The matrix.0.1 field must be a number. (and 1 more error)",
        errors: { "matrix.0.1": ["The matrix.0.1 field must be a number."], "matrix.1.0": ["The matrix.1.0 field must not be greater than 9."] },
      });
    });

    it("turns AhpService errors into a 422 message", async () => {
      expect(await ahpCompute({ matrix: [[1, 2, 3], [0.5, 1], [1 / 3, 1, 1]] })).toStrictEqual({
        status: 422,
        body: { message: "Row 1 length does not match matrix dimension 3." },
      });
      expect(await ahpCompute({ matrix: [[1, 2], [2, 1]] })).toStrictEqual({ status: 422, body: { message: "Matrix is not reciprocal at [0][1]." } });
    });
  });

  describe("POST /api/admin/ahp/apply", () => {
    it("saves commercial weights to commercial_weight and default_weight, with updated_at", async () => {
      const before = await criteriaRows();
      const result = await ahpApply(staff(), { analysis_type: "commercial", matrix: consistent(WEIGHTS) });
      const computed = new AhpService().compute(consistent(WEIGHTS));

      expect(result).toStrictEqual({
        status: 200,
        body: {
          message: "AHP weights applied to commercial analysis.",
          analysis_type: "commercial",
          criteria_count: 7,
          weights: computed.weights,
          lambda_max: computed.lambda_max,
          ci: computed.ci,
          cr: computed.cr,
          cr_pct: computed.cr_pct,
        },
      });

      const after = await criteriaRows();
      expect(after.map((row) => row.commercial_weight)).toEqual(WEIGHTS.map((w) => w.toFixed(4)));
      expect(after.map((row) => row.default_weight)).toEqual(WEIGHTS.map((w) => w.toFixed(4)));
      expect(after.map((row) => row.residential_weight)).toEqual(before.map((row) => row.residential_weight));
      expect(after.every((row) => row.updated_at.getTime() === NOW.getTime())).toBe(true);
    });

    it("saves another land use's weights to its own column only", async () => {
      const before = await criteriaRows();
      const weights = [0.35, 0.15, 0.1, 0.1, 0.1, 0.1, 0.1];
      expect((await ahpApply(staff(), { analysis_type: "residential", matrix: consistent(weights) })).status).toBe(200);

      const after = await criteriaRows();
      expect(after.map((row) => row.residential_weight)).toEqual(weights.map((w) => w.toFixed(4)));
      expect(after.map((row) => [row.commercial_weight, row.default_weight])).toEqual(before.map((row) => [row.commercial_weight, row.default_weight]));
    });

    it("refuses CR >= 10% with Laravel's message and writes nothing", async () => {
      const before = await criteriaRows();
      const computed = new AhpService().compute(inconsistent());
      expect(computed.cr).toBeGreaterThanOrEqual(0.1);

      expect(await ahpApply(staff(), { analysis_type: "industrial", matrix: inconsistent() })).toStrictEqual({
        status: 422,
        body: {
          message: `Consistency Ratio ${computed.cr_pct}% is not below 10%. Adjust the pairwise comparisons until CR < 10%.`,
          cr: computed.cr,
          cr_pct: computed.cr_pct,
          valid: false,
        },
      });
      expect(await criteriaRows()).toEqual(before);
    });

    it("needs one row and one column per criterion, with the custom messages", async () => {
      const before = await criteriaRows();
      expect(await ahpApply(staff(), { analysis_type: "commercial", matrix: consistent([0.5, 0.3, 0.2]) })).toStrictEqual({
        status: 422,
        body: {
          message: "The matrix must have one row per criterion (7). (and 3 more errors)",
          errors: {
            matrix: ["The matrix must have one row per criterion (7)."],
            "matrix.0": ["Each matrix row must have one value per criterion (7)."],
            "matrix.1": ["Each matrix row must have one value per criterion (7)."],
            "matrix.2": ["Each matrix row must have one value per criterion (7)."],
          },
        },
      });
      expect((await ahpApply(staff(), { matrix: consistent(WEIGHTS) })).body).toStrictEqual({
        message: "The analysis type field is required.",
        errors: { analysis_type: ["The analysis type field is required."] },
      });
      expect(await criteriaRows()).toEqual(before);
    });

    it("returns AhpService errors as a 422 message", async () => {
      const matrix = consistent(WEIGHTS);
      matrix[0][1] = 3;
      expect(await ahpApply(staff(), { analysis_type: "commercial", matrix })).toStrictEqual({
        status: 422,
        body: { message: "Matrix is not reciprocal at [0][1]." },
      });
    });

    it("cannot write as a viewer even if the route guard were bypassed: the upsert hits RLS and no row changes", async () => {
      const before = await criteriaRows();
      await expect(ahpApply(staff(VIEWER), { analysis_type: "agricultural", matrix: consistent(WEIGHTS) })).rejects.toThrow(
        /row-level security policy for table "suitability_criteria"/,
      );
      expect(await criteriaRows()).toEqual(before);
    });

    it("writes as a planner too, through the same upsert, keeping every other column", async () => {
      const before = (await db.query<Record<string, unknown>>("select * from suitability_criteria order by criteria_id")).rows;
      const later = new Date("2026-12-09T00:00:00.000Z");
      const weights = [0.2, 0.2, 0.2, 0.1, 0.1, 0.1, 0.1];
      const planner: SuitabilityContext = { core: sqlCoreData(db), store: sqlSuitabilityStore(db, PLANNER), userId: PLANNER, now: () => later };
      expect((await ahpApply(planner, { analysis_type: "agricultural", matrix: consistent(weights) })).status).toBe(200);

      const after = (await db.query<Record<string, unknown>>("select * from suitability_criteria order by criteria_id")).rows;
      expect(after).toEqual(
        before.map((row, index) => ({ ...row, agricultural_weight: weights[index].toFixed(4), updated_at: later })),
      );
    });
  });
}
