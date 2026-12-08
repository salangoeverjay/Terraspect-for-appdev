// Contract tests: GET /api/suitability, /rankings, /summary, /breakdown and /{id} against the Laravel fixtures.
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { breakdown, index, laravelDate, rankings, show, summary, type SuitabilityContext } from "@/lib/suitability/controller";
import { normalizeTies } from "../helpers/normalize-ties";
import { sqlCoreData } from "../helpers/pglite";
import { asJson, fixture, fixtures, queryOf, stripTimestamps } from "./fixtures";
import { sqlSuitabilityStore } from "./sql-store";

/** Registers the tests; `database` resolves to the seeded PGlite shared by tests/suitability/routes.test.ts. */
export function readRouteTests(database: () => Promise<PGlite>): void {
  let db: PGlite;
  let ctx: () => SuitabilityContext;

  beforeAll(async () => {
    db = await database();
    ctx = () => ({ core: sqlCoreData(db), store: sqlSuitabilityStore(db) });
  });

  type Body = Record<string, unknown>;

  describe("GET /api/suitability", () => {
    it("equals the fixture (zones by name with their latest analysis)", async () => {
      const f = fixture("suitability.json");
      const result = await index(ctx());

      expect(result.status).toBe(f.status);
      expect(stripTimestamps(asJson(result.body))).toStrictEqual(stripTimestamps(f.body));
    });

    it("serialises date_created like Laravel's datetime cast", async () => {
      const result = asJson((await index(ctx())).body) as { data: { latest_analysis: { date_created: string } | null }[] };
      expect(result.data[0].latest_analysis?.date_created).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/);
      expect(laravelDate("2026-12-05 18:30:43+00")).toBe("2026-12-05T18:30:43.000000Z");
      expect(laravelDate(null)).toBeNull();
    });
  });

  describe("GET /api/suitability/rankings", () => {
    const cases = fixtures("suitability__rankings");

    it("has the 7 fixtures", () => {
      expect(cases).toHaveLength(7);
    });

    it.each(cases.map((f) => [f.file, f] as const))("%s", async (_file, f) => {
      const result = await rankings(ctx(), queryOf(f));
      expect(result.status).toBe(f.status);

      const ours = asJson(result.body) as Body;
      const expected = f.body as Body;
      if (f.status !== 200) {
        expect(ours).toStrictEqual(expected);

        return;
      }
      const { data: ourRows, ...ourRest } = ours as Body & { data: Body[] };
      const { data: expectedRows, ...expectedRest } = expected as Body & { data: Body[] };
      expect(ourRest).toStrictEqual(expectedRest);
      expect(Object.keys(ours)).toEqual(Object.keys(expected));
      // Ruling R8: tied scores are in physical row order on the live site, zone_unit_id order here
      expect(normalizeTies(ourRows, "total_score")).toStrictEqual(normalizeTies(expectedRows, "total_score"));
    });

    it("rejects an empty analysis_type like Laravel's sometimes|in rule", async () => {
      const result = await rankings(ctx(), { analysis_type: null });
      expect(result).toStrictEqual({
        status: 422,
        body: { message: "The selected analysis type is invalid.", errors: { analysis_type: ["The selected analysis type is invalid."] } },
      });
    });
  });

  describe("GET /api/suitability/summary", () => {
    type Score = { pct: number; level: string; rank: number };
    type Zone = { zone_unit_id: number; unit_name: string; unit_type: string; scores: Record<string, Score> };

    /** Per land use: rows by rank with ties (equal pct) normalised (R8), so positional ranks agree on both sides. */
    function ranksByType(zones: Zone[]) {
      const types = [...new Set(zones.flatMap((z) => Object.keys(z.scores)))];

      return Object.fromEntries(
        types.map((type) => {
          const rows = zones
            .filter((z) => z.scores[type])
            .map((z) => ({ zone_unit_id: z.zone_unit_id, ...z.scores[type] }))
            .sort((a, b) => a.rank - b.rank);

          return [type, normalizeTies(rows, "pct")];
        }),
      );
    }

    it("equals the fixture, ties normalised per land use", async () => {
      const f = fixture("suitability__summary.json");
      const result = await summary(ctx());
      expect(result.status).toBe(f.status);

      const ours = (asJson(result.body) as { data: Zone[] }).data;
      const expected = (f.body as { data: Zone[] }).data;
      const withoutRanks = (zones: Zone[]) =>
        zones.map((z) => ({ ...z, scores: Object.fromEntries(Object.entries(z.scores).map(([type, { pct, level }]) => [type, { pct, level }])) }));

      expect(withoutRanks(ours)).toStrictEqual(withoutRanks(expected));
      expect(ranksByType(ours)).toStrictEqual(ranksByType(expected));
    });
  });

  describe("GET /api/suitability/breakdown", () => {
    const cases = fixtures("suitability__breakdown__");

    it("has the 7 fixtures", () => {
      expect(cases).toHaveLength(7);
    });

    it.each(cases.map((f) => [f.file, f] as const))("%s", async (_file, f) => {
      const result = await breakdown(ctx(), queryOf(f));
      expect(result.status).toBe(f.status);
      expect(asJson(result.body)).toStrictEqual(f.body);
    });

    it("validates like Laravel: required, in, integer and exists, with the error summary", async () => {
      expect((await breakdown(ctx(), {})).body).toStrictEqual({
        message: "The analysis type field is required. (and 1 more error)",
        errors: { analysis_type: ["The analysis type field is required."], zone_unit_id: ["The zone unit id field is required."] },
      });
      expect((await breakdown(ctx(), { analysis_type: "tourism", zone_unit_id: "9999" })).body).toStrictEqual({
        message: "The selected analysis type is invalid. (and 1 more error)",
        errors: { analysis_type: ["The selected analysis type is invalid."], zone_unit_id: ["The selected zone unit id is invalid."] },
      });
      expect((await breakdown(ctx(), { analysis_type: "commercial", zone_unit_id: "4.5" })).body).toStrictEqual({
        message: "The zone unit id field must be an integer. (and 1 more error)",
        errors: { zone_unit_id: ["The zone unit id field must be an integer.", "The selected zone unit id is invalid."] },
      });
    });
  });

  describe("GET /api/suitability/{id}", () => {
    it.each(["suitability__4.json", "suitability__12.json", "suitability__9999.json"])("%s", async (file) => {
      const f = fixture(file);
      const id = f.request.path.split("/").pop() as string;
      const result = await show(ctx(), id, f.request.path.slice(1));

      expect(result.status).toBe(f.status);
      expect(stripTimestamps(asJson(result.body))).toStrictEqual(stripTimestamps(f.body));
    });

    it("answers a non-numeric id like an unmatched Laravel route (whereNumber)", async () => {
      expect(await show(ctx(), "abc", "suitability/abc")).toStrictEqual({
        status: 404,
        body: { message: "The route suitability/abc could not be found." },
      });
      expect((await show(ctx(), "-4", "suitability/-4")).status).toBe(404);
      expect((await show(ctx(), "004", "suitability/004")).body).toMatchObject({ data: { analysis_id: 4 } });
    });
  });
}
