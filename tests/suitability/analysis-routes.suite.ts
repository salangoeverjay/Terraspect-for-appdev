// POST /api/suitability/calculate and /nlp: results, stored rows (as the signed-in staff user, RLS on),
// validation and the study-area rule.
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { SuitabilityScoreService } from "@/lib/core/suitability-score";
import { calculate, fromNlp, show, type SuitabilityContext } from "@/lib/suitability/controller";
import { sqlCoreData } from "../helpers/pglite";
import { asJson } from "./fixtures";
import { PLANNER, sqlSuitabilityStore, VIEWER } from "./sql-store";

/** Registers the tests; `database` resolves to the seeded PGlite shared by tests/suitability/routes.test.ts. */
export function analysisRouteTests(database: () => Promise<PGlite>): void {
  let db: PGlite;
  const NOW = new Date("2026-12-08T01:02:03.000Z");

  beforeAll(async () => {
    db = await database();
  });

  const staff = (userId = PLANNER): SuitabilityContext => ({ core: sqlCoreData(db), store: sqlSuitabilityStore(db, userId), userId, now: () => NOW });

  async function analysisCount(): Promise<number> {
    return (await db.query<{ count: number }>("select count(*)::int as count from suitability_analyses")).rows[0].count;
  }

  type Row = Record<string, unknown>;

  describe("POST /api/suitability/calculate", () => {
    it("scores one barangay, stores the analysis credited to the user and returns Laravel's shape", async () => {
      const before = await analysisCount();
      const result = await calculate(staff(), { analysis_type: "residential", zone_unit_id: 4, use_subtype: "subdivision" });
      expect(result.status).toBe(200);

      const body = asJson(result.body) as { data: Row; message: string };
      expect(body.message).toBe("Analysis complete.");
      expect(Object.keys(body.data)).toEqual([
        "analysis_id",
        "rank",
        "zone_unit_id",
        "unit_name",
        "unit_type",
        "settlement_tier",
        "analysis_type",
        "use_subtype",
        "scores",
        "total_score",
        "total_pct",
        "suitability_level",
        "criteria_breakdown",
        "applied_weights",
        "constraint",
      ]);

      const expected = await new SuitabilityScoreService(sqlCoreData(db)).calculate(
        (await db.query<Row>("select * from zone_units where zone_unit_id = 4")).rows[0] as never,
        "residential",
        "subdivision",
      );
      expect(body.data).toMatchObject({
        rank: null,
        zone_unit_id: 4,
        unit_name: "J.P. Laurel",
        settlement_tier: "CBD",
        analysis_type: "residential",
        use_subtype: "subdivision",
        scores: expected.scores,
        total_score: expected.total_score,
        total_pct: expected.total_pct,
        suitability_level: expected.suitability_level,
        criteria_breakdown: expected.criteria_breakdown,
        applied_weights: expected.applied_weights,
        constraint: expected.constraint,
      });
      expect(await analysisCount()).toBe(before + 1);

      const stored = (await db.query<Row>("select * from suitability_analyses where analysis_id = $1", [body.data.analysis_id])).rows[0];
      expect(stored).toMatchObject({
        zone_unit_id: 4,
        user_id: PLANNER,
        analysis_type: "residential",
        use_subtype: "subdivision",
        total_score: expected.total_score.toFixed(4),
        suitability_level: expected.suitability_level,
        criteria_breakdown: expected.criteria_breakdown,
        applied_weights: expected.applied_weights,
      });
      expect(stored.created_at).toEqual(NOW);
      expect(stored.updated_at).toEqual(NOW);

      // The stored run reads back through GET /api/suitability/{id}
      const shown = asJson((await show(staff(), String(body.data.analysis_id), "suitability/x")).body) as { data: Row };
      expect(shown.data).toMatchObject({ analysis_id: body.data.analysis_id, total_score: expected.total_score.toFixed(4), total_pct: expected.total_pct });
    });

    it("scores every barangay (zone_unit_id null), stores one row each, ranks them and keeps the ids in order", async () => {
      const before = await analysisCount();
      const result = await calculate(staff(), { analysis_type: "agricultural", zone_unit_id: null });
      const body = asJson(result.body) as { data: Row[]; count: number; message: string };

      expect(result.status).toBe(200);
      expect(body.count).toBe(40);
      expect(body.message).toBe("Analysis complete for all 40 zone units.");
      expect(body.data.map((r) => r.rank)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
      const ids = body.data.map((r) => Number(r.analysis_id));
      expect(ids).toEqual([...ids].sort((a, b) => a - b));
      expect(await analysisCount()).toBe(before + 40);

      const stored = (await db.query<{ analysis_id: number; zone_unit_id: number; total_score: string }>(
        "select analysis_id, zone_unit_id, total_score from suitability_analyses where analysis_id = any($1::bigint[]) order by analysis_id",
        [ids],
      )).rows;
      expect(stored.map((r) => [Number(r.analysis_id), r.zone_unit_id, Number(r.total_score)])).toEqual(
        body.data.map((r) => [r.analysis_id, r.zone_unit_id, r.total_score]),
      );
    });

    it("treats a missing zone_unit_id as all zones, limited to the study area for reforestation", async () => {
      const body = asJson((await calculate(staff(), { analysis_type: "reforestation" })).body) as { data: Row[]; count: number };
      expect(body.count).toBe(2);
      expect(body.data.map((r) => r.unit_name)).toEqual(["J.P. Laurel", "San Pedro"]);
    });

    it("refuses a barangay outside the reforestation study area and stores nothing", async () => {
      const before = await analysisCount();
      expect(await calculate(staff(), { analysis_type: "reforestation", zone_unit_id: 12 })).toStrictEqual({
        status: 422,
        body: {
          message:
            "A.O. Floirendo is outside the reforestation study area. Reforestation study area: J.P. Laurel and San Pedro (barangays with mapped reforestation or mangrove sites, including proposed ones). Other barangays are not part of the reforestation study.",
        },
      });
      expect(await analysisCount()).toBe(before);
    });

    it("validates like Laravel", async () => {
      expect(await calculate(staff(), {})).toStrictEqual({
        status: 422,
        body: { message: "The analysis type field is required.", errors: { analysis_type: ["The analysis type field is required."] } },
      });
      expect((await calculate(staff(), { analysis_type: "commercial", zone_unit_id: 9999, use_subtype: "x".repeat(101) })).body).toStrictEqual({
        message: "The selected zone unit id is invalid. (and 1 more error)",
        errors: {
          zone_unit_id: ["The selected zone unit id is invalid."],
          use_subtype: ["The use subtype field must not be greater than 100 characters."],
        },
      });
      expect((await calculate(staff(), { analysis_type: "commercial", use_subtype: ["a"] })).body).toMatchObject({
        errors: { use_subtype: ["The use subtype field must be a string."] },
      });
    });

    it("cannot store as a viewer even if the route guard were bypassed (RLS)", async () => {
      const before = await analysisCount();
      await expect(calculate(staff(VIEWER), { analysis_type: "commercial", zone_unit_id: 4 })).rejects.toThrow(/row-level security/);
      expect(await analysisCount()).toBe(before);
    });
  });

  describe("POST /api/suitability/nlp", () => {
    it("detects the land use and subtype, stores the top 5 and explains each", async () => {
      const before = await analysisCount();
      const result = await fromNlp(staff(), { query: "Best place for a GROCERY store" });
      const body = asJson(result.body) as { query: string; detected_type: string; use_subtype: string | null; top_results: Row[] };

      expect(result.status).toBe(200);
      expect(Object.keys(body)).toEqual(["query", "detected_type", "use_subtype", "top_results"]);
      expect(body).toMatchObject({ query: "Best place for a GROCERY store", detected_type: "commercial", use_subtype: "grocery" });
      expect(body.top_results).toHaveLength(5);
      expect(body.top_results.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
      expect(await analysisCount()).toBe(before + 5);

      const ranked = await new SuitabilityScoreService(sqlCoreData(db)).calculateAll("commercial", "grocery");
      expect(body.top_results.map((r) => r.zone_unit_id)).toEqual(ranked.slice(0, 5).map((r) => r.zone.zone_unit_id));
      for (const row of body.top_results) {
        expect(Object.keys(row).at(-1)).toBe("explanation");
        expect(row.explanation).toMatch(new RegExp(`^${String(row.unit_name).replace(/\./g, "\\.")} scores ${row.total_pct}% — ${row.suitability_level}\\. `));
      }
    });

    it("builds the explanation with Laravel's wording", async () => {
      // Gredu: CBD, the densest barangay, top commercial unit
      const body = asJson((await fromNlp(staff(), { query: "Where can we open a mall?" })).body) as { use_subtype: string; top_results: Row[] };
      const gredu = body.top_results[0];
      expect(body.use_subtype).toBe("mall");
      expect(gredu.unit_name).toBe("Gredu");
      const constraint = gredu.constraint as { available_area_ha: number };
      const scores = gredu.scores as Record<string, number>;
      expect(scores.population).toBe(1);
      expect(gredu.explanation).toContain(`About ${constraint.available_area_ha} ha is free of development constraints. `);
      expect(gredu.explanation).toContain("High population density (14910.00 p/ha) supports mall demand. ");
      expect(gredu.explanation).toMatch(/Located in the central business district\.$/);
    });

    it("explains an excluded barangay by its main constraint", async () => {
      const body = asJson((await fromNlp(staff(), { query: "plant trees" })).body) as { detected_type: string; use_subtype: null; top_results: Row[] };
      expect(body.detected_type).toBe("reforestation");
      expect(body.use_subtype).toBeNull();
      expect(body.top_results.map((r) => r.explanation)).toEqual([
        "J.P. Laurel scores 0% — Not Suitable. Excluded by development constraints: only 4.8% of its zoned land is available (mainly General Commercial).",
        expect.stringMatching(/^San Pedro scores 0% — Not Suitable\. Excluded by development constraints: only [\d.]+% of its zoned land is available \(mainly General Commercial\)\.$/),
      ]);
    });

    it("validates the query", async () => {
      expect(await fromNlp(staff(), { query: "x".repeat(501) })).toStrictEqual({
        status: 422,
        body: {
          message: "The query field must not be greater than 500 characters.",
          errors: { query: ["The query field must not be greater than 500 characters."] },
        },
      });
      expect((await fromNlp(staff(), {})).status).toBe(422);
    });
  });
}
