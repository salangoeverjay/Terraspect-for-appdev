// Contract tests: GET /api/suitability/compare and /sensitivity against the Laravel fixtures, plus the
// comparison and sensitivity maths on small hand-checked inputs.
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { SuitabilityScoreService } from "@/lib/core/suitability-score";
import { SuitabilityComparisonService } from "@/lib/suitability/comparison";
import { compare, sensitivity, type SuitabilityContext } from "@/lib/suitability/controller";
import { SuitabilitySensitivityService } from "@/lib/suitability/sensitivity";
import { normalizeTies } from "../helpers/normalize-ties";
import { sqlCoreData } from "../helpers/pglite";
import { asJson, fixtures, queryOf } from "./fixtures";
import { sqlSuitabilityStore } from "./sql-store";

/** Registers the tests; `database` resolves to the seeded PGlite shared by tests/suitability/routes.test.ts. */
export function methodRouteTests(database: () => Promise<PGlite>): void {
  let db: PGlite;
  let ctx: () => SuitabilityContext;

  beforeAll(async () => {
    db = await database();
    ctx = () => ({ core: sqlCoreData(db), store: sqlSuitabilityStore(db) });
  });

  type Body = Record<string, unknown>;
  type Unit = Body & { methods: Body | null };

  describe("GET /api/suitability/compare", () => {
    const cases = fixtures("suitability__compare__");

    it("has the 5 fixtures", () => {
      expect(cases).toHaveLength(5);
    });

    it.each(cases.map((f) => [f.file, f] as const))("%s", async (_file, f) => {
      const result = await compare(ctx(), queryOf(f));
      expect(result.status).toBe(f.status);

      const ours = asJson(result.body) as { data: Body & { units: Unit[] } } & Body;
      const expected = f.body as { data: Body & { units: Unit[] } } & Body;
      const { units: ourUnits, ...ourData } = ours.data;
      const { units: expectedUnits, ...expectedData } = expected.data;

      expect({ ...ours, data: ourData }).toStrictEqual({ ...expected, data: expectedData });
      // Ruling R8: units follow the calculateAll order, so tied AHP-WLC scores are normalised on both sides;
      // the TOPSIS/EWM ranks are competition ranks computed from the scores, so they do not depend on order
      const normalise = (units: Unit[]) => normalizeTies(units, "methods.ahp_wlc.score", { rankKeys: ["methods.ahp_wlc.rank"] });
      expect(normalise(ourUnits)).toStrictEqual(normalise(expectedUnits));
    });

    it("validates analysis_type", async () => {
      expect(await compare(ctx(), {})).toStrictEqual({
        status: 422,
        body: { message: "The analysis type field is required.", errors: { analysis_type: ["The analysis type field is required."] } },
      });
    });
  });

  describe("GET /api/suitability/sensitivity", () => {
    const cases = fixtures("suitability__sensitivity__");

    it("has the 5 fixtures", () => {
      expect(cases).toHaveLength(5);
    });

    /** changed_units lists names in the (tie-dependent) eligible order: compare them as sets. */
    const sortChangedUnits = (body: unknown) => {
      const copy = structuredClone(body) as { data: { criteria: { results: { changed_units: string[] }[] }[] } };
      for (const row of copy.data.criteria) {
        for (const cell of row.results) {
          cell.changed_units.sort();
        }
      }

      return copy;
    };

    it.each(cases.map((f) => [f.file, f] as const))("%s", async (_file, f) => {
      const result = await sensitivity(ctx(), queryOf(f));
      expect(result.status).toBe(f.status);
      expect(sortChangedUnits(asJson(result.body))).toStrictEqual(sortChangedUnits(f.body));
    });

    it("validates analysis_type", async () => {
      expect((await sensitivity(ctx(), { analysis_type: "bogus" })).status).toBe(422);
    });
  });

  describe("comparison maths", () => {
    const service = () => new SuitabilityComparisonService(new SuitabilityScoreService(sqlCoreData(db)));

    it("ranks by descending score with competition or average ranks for ties (within 1e-9)", () => {
      expect(service().ranks([0.5, 0.9, 0.5, 0.1])).toEqual([2, 1, 2, 4]);
      expect(service().ranks([0.5, 0.9, 0.5 + 1e-12, 0.1], true)).toEqual([2.5, 1, 2.5, 4]);
    });

    it("computes Spearman's rho, 1 for constant or tiny inputs", () => {
      expect(service().spearman([1, 2, 3], [3, 2, 1])).toBeCloseTo(-1, 12);
      expect(service().spearman([1, 2, 3], [10, 20, 30])).toBeCloseTo(1, 12);
      expect(service().spearman([1, 1, 1], [1, 2, 3])).toBe(1);
      expect(service().spearman([1], [2])).toBe(1);
    });

    it("gives equal entropy weights when no criterion varies, and needs two alternatives", () => {
      expect(service().entropyWeights([[0.5, 0.2], [0.5, 0.2]])).toEqual([0.5, 0.5]);
      expect(() => service().entropyWeights([[1, 2]])).toThrow("EWM needs at least two alternatives.");
    });

    it("scores TOPSIS closeness 1 for the ideal and 0 for the anti-ideal unit", () => {
      const closeness = service().topsis([[1, 1], [0, 0], [0.5, 0.5]], [0.5, 0.5]);
      expect(closeness[0]).toBe(1);
      expect(closeness[1]).toBe(0);
      expect(closeness[2]).toBeCloseTo(0.5, 12);
      expect(service().topsis([], [0.5])).toEqual([]);
    });

    it("puts ranks into quarters", () => {
      expect([1, 2, 3, 4, 5, 6, 7, 8].map((rank) => service().rankQuarter(rank, 8))).toEqual([
        "Top quarter",
        "Top quarter",
        "Second quarter",
        "Second quarter",
        "Third quarter",
        "Third quarter",
        "Bottom quarter",
        "Bottom quarter",
      ]);
    });

    it("perturbs one weight and rescales the others to sum 1", () => {
      const sensitivityService = new SuitabilitySensitivityService(service());
      const weights = sensitivityService.perturb([0.5, 0.3, 0.2], 0, 0.2);
      expect(weights[0]).toBeCloseTo(0.6, 12);
      expect(weights[1] + weights[2]).toBeCloseTo(0.4, 12);
      expect(sensitivityService.perturb([1, 0], 0, 0.2)).toEqual([1, 0]);
    });
  });
}
