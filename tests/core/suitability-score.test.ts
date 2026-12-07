import type { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toFloat } from "@/lib/core/php";
import { ReforestationStudyArea } from "@/lib/core/study-area";
import { SuitabilityScoreService } from "@/lib/core/suitability-score";
import { zoneWithDataFromRow } from "@/lib/core/supabase-data";
import { ANALYSIS_TYPES, type SuitabilityAnalysis, type ZoneHazardData, type ZoneUnit } from "@/lib/core/types";
import { normalizeTies } from "../helpers/normalize-ties";
import { seededDatabase, sqlCoreData } from "../helpers/pglite";

let db: PGlite;

beforeAll(async () => {
  db = await seededDatabase();
});

afterAll(async () => {
  await db.close();
});

const FIXTURES = "tests/fixtures/laravel";

type Fixture = { request: { method: string; path: string; query: Record<string, string | number> }; status: number; body: Record<string, unknown> };

function fixtures(prefix: string): Fixture[] {
  return readdirSync(FIXTURES)
    .filter((file) => file.startsWith(prefix))
    .map((file) => JSON.parse(readFileSync(`${FIXTURES}/${file}`, "utf8")) as Fixture);
}

async function zoneRow(zoneUnitId: number): Promise<ZoneUnit> {
  return (await db.query<ZoneUnit>("select * from zone_units where zone_unit_id = $1", [zoneUnitId])).rows[0];
}

describe("levelFor", () => {
  it("uses the config's class cut-offs", () => {
    expect(SuitabilityScoreService.levelFor(0.75)).toBe("Highly Suitable");
    expect(SuitabilityScoreService.levelFor(0.7499)).toBe("Moderately Suitable");
    expect(SuitabilityScoreService.levelFor(0.5)).toBe("Moderately Suitable");
    expect(SuitabilityScoreService.levelFor(0.25)).toBe("Low Suitability");
    expect(SuitabilityScoreService.levelFor(0.2499)).toBe("Not Suitable");
    expect(SuitabilityScoreService.levelFor(0)).toBe("Not Suitable");
    expect(SuitabilityScoreService.levelFor(-1)).toBe("Not Suitable");
  });
});

describe("parity with laravel.suitability_analyses (seeded in public.suitability_analyses)", () => {
  it("reproduces every stored score, level, breakdown and applied weights exactly", async () => {
    const stored = (await db.query<SuitabilityAnalysis>("select * from suitability_analyses order by analysis_id")).rows;
    expect(stored).toHaveLength(162);

    const service = new SuitabilityScoreService(sqlCoreData(db));
    const mismatches: string[] = [];

    for (const row of stored) {
      // A bare zone row: calculate() loads the hazard, soil and zoning relations itself (Laravel's loadMissing)
      const result = await service.calculate(await zoneRow(row.zone_unit_id), row.analysis_type);
      const expected = {
        flood: toFloat(row.flood_score),
        slope: toFloat(row.slope_score),
        soil: toFloat(row.soil_score),
        population: toFloat(row.population_score),
        saturation: toFloat(row.saturation_score),
        liquefaction: toFloat(row.liquefaction_score),
        total_score: toFloat(row.total_score),
        suitability_level: row.suitability_level,
        criteria_breakdown: row.criteria_breakdown,
        applied_weights: row.applied_weights,
        breakdown_keys: Object.keys(row.criteria_breakdown ?? {}),
        weight_keys: Object.keys(row.applied_weights ?? {}),
      };
      const actual = {
        flood: result.scores.flood,
        slope: result.scores.slope,
        soil: result.scores.soil,
        population: result.scores.population,
        saturation: result.scores.saturation,
        liquefaction: result.scores.liquefaction,
        total_score: result.total_score,
        suitability_level: result.suitability_level,
        criteria_breakdown: result.criteria_breakdown,
        applied_weights: result.applied_weights,
        breakdown_keys: Object.keys(result.criteria_breakdown),
        weight_keys: Object.keys(result.applied_weights),
      };
      try {
        expect(actual).toStrictEqual(expected);
      } catch {
        mismatches.push(`analysis ${row.analysis_id} (zone ${row.zone_unit_id}, ${row.analysis_type}): ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
      }
    }

    expect(mismatches).toEqual([]);
  });

  it("ranks each land use in the stored order (rows were stored in rank order, ties by zone_unit_id)", async () => {
    const service = new SuitabilityScoreService(sqlCoreData(db));

    for (const type of ANALYSIS_TYPES) {
      const stored = (
        await db.query<{ zone_unit_id: number; total_score: string }>(
          "select zone_unit_id, total_score from suitability_analyses where analysis_type = $1 order by analysis_id",
          [type],
        )
      ).rows;
      const ranked = await service.calculateAll(type);
      expect(ranked.map((r) => r.total_score), type).toEqual(stored.map((r) => toFloat(r.total_score)));
      expect(ranked.map((r) => r.rank)).toEqual(stored.map((_, index) => index + 1));
      expect(ranked.map((r) => r.zone.zone_unit_id), type).toEqual(stored.map((r) => r.zone_unit_id));
    }
  });
});

describe("fixture spot checks", () => {
  it("matches the per-criterion numbers of every 200 /suitability/breakdown fixture", async () => {
    const service = new SuitabilityScoreService(sqlCoreData(db));
    const checked = fixtures("suitability__breakdown__").filter((f) => f.status === 200);
    expect(checked.length).toBeGreaterThanOrEqual(5);

    for (const fixture of checked) {
      const data = fixture.body.data as Record<string, unknown>;
      const result = await service.calculate(await zoneRow(Number(fixture.request.query.zone_unit_id)), String(fixture.request.query.analysis_type));
      const criteria = Object.entries(result.criteria_breakdown).map(([criterion, v]) => ({ criterion, score: v.score, weight: v.weight, weighted: v.weighted }));

      expect(criteria).toStrictEqual(data.criteria);
      expect(result.total_score).toBe(data.total_score);
      expect(result.total_pct).toBe(data.total_pct);
      expect(result.suitability_level).toBe(data.suitability_level);
      expect(result.constraint).toStrictEqual(data.constraint);
      expect(Object.keys(result.constraint?.reasons ?? {})).toEqual(Object.keys((data.constraint as { reasons: object }).reasons));
    }
  });

  it("matches every 200 /suitability/rankings fixture row (rank, scores, level, weights), ties normalised", async () => {
    const service = new SuitabilityScoreService(sqlCoreData(db));
    const checked = fixtures("suitability__rankings").filter((f) => f.status === 200);
    expect(checked.length).toBe(6);

    for (const fixture of checked) {
      const body = fixture.body as { analysis_type: string; data: Record<string, unknown>[] };
      const ranked = await service.calculateAll(body.analysis_type);
      const rows = ranked.map((r) => ({
        rank: r.rank,
        zone_unit_id: r.zone.zone_unit_id,
        unit_name: r.zone.unit_name,
        total_score: r.total_score,
        total_pct: r.total_pct,
        suitability_level: r.suitability_level,
        flood_score: r.scores.flood,
        slope_score: r.scores.slope,
        soil_score: r.scores.soil,
        liquefaction_score: r.scores.liquefaction,
        population_score: r.scores.population,
        saturation_score: r.scores.saturation,
        zoning_score: r.scores.zoning,
        applied_weights: r.applied_weights,
      }));
      const expected = body.data.map((d) => ({
        rank: d.rank,
        zone_unit_id: d.zone_unit_id,
        unit_name: d.unit_name,
        total_score: d.total_score,
        total_pct: d.total_pct,
        suitability_level: d.suitability_level,
        flood_score: d.flood_score,
        slope_score: d.slope_score,
        soil_score: d.soil_score,
        liquefaction_score: d.liquefaction_score,
        population_score: d.population_score,
        saturation_score: d.saturation_score,
        zoning_score: d.zoning_score,
        applied_weights: d.applied_weights,
      }));
      // Ruling R8: the live site orders tied scores by physical row order; compare with ties normalised
      expect(normalizeTies(rows, "total_score"), body.analysis_type).toStrictEqual(normalizeTies(expected, "total_score"));
    }
  });
});

describe("calculate", () => {
  it("returns the PHP result shape", async () => {
    const service = new SuitabilityScoreService(sqlCoreData(db));
    const result = await service.calculate(await zoneRow(4), "commercial", "retail");

    expect(Object.keys(result)).toEqual([
      "zone",
      "analysis_type",
      "use_subtype",
      "scores",
      "total_score",
      "total_pct",
      "suitability_level",
      "assessed",
      "criteria_breakdown",
      "applied_weights",
      "constraint",
    ]);
    expect(Object.keys(result.scores)).toEqual(["flood", "slope", "liquefaction", "population", "saturation", "soil", "zoning"]);
    expect(result.use_subtype).toBe("retail");
    expect(result.assessed).toBe(true);
    expect(result.zone.zone_unit_id).toBe(4);
    expect(result.zone.hazard_data?.zone_unit_id).toBe(4);
    expect(Object.keys(result.constraint ?? {})).toEqual(["excluded", "available_share", "available_area_ha", "constrained_ha", "reasons"]);
  });

  it("uses criteria passed in instead of reading them again", async () => {
    const data = sqlCoreData(db);
    const service = new SuitabilityScoreService(data);
    const criteria = await data.criteria();
    const [zone] = await data.zonesWithData({ zoneUnitIds: [4] });
    await service.calculate(zone, "commercial", null, criteria);
    expect(data.calls.criteria).toBe(1);
    expect(data.calls.zoneRelations).toBeUndefined();
  });

  it("loads the relations a partial select left out (Laravel's loadMissing) and keeps the ones it has", async () => {
    const data = sqlCoreData(db);
    const service = new SuitabilityScoreService(data);
    const hazard = (await db.query<{ row: ZoneHazardData }>("select to_jsonb(h) as row from zone_hazard_data h where zone_unit_id = 4")).rows.map((r) => r.row);
    const partial = zoneWithDataFromRow({ ...(await zoneRow(4)), zone_hazard_data: hazard });

    expect(partial).toHaveProperty("hazard_data");
    expect(partial).not.toHaveProperty("soil_data");
    expect(partial).not.toHaveProperty("zoning_data");

    const fromPartial = await service.calculate(partial, "commercial");
    const fromBare = await service.calculate(await zoneRow(4), "commercial");
    expect(data.calls.zoneRelations).toBe(2);
    expect(fromPartial.zone.zoning_data.length).toBeGreaterThan(0);
    expect(fromPartial.zone.soil_data?.zone_unit_id).toBe(4);
    const { zone: _a, ...partialResult } = fromPartial;
    const { zone: _b, ...bareResult } = fromBare;
    void _a;
    void _b;
    expect(partialResult).toStrictEqual(bareResult);
    expect(partialResult.constraint?.excluded).toBe(false);
  });

  it("treats Object.prototype names as unknown keys, not inherited properties", async () => {
    const service = new SuitabilityScoreService(sqlCoreData(db));
    const zone = { ...(await zoneRow(4)), dominant_slope_class: "constructor" };

    for (const type of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      const result = await service.calculate(zone, type);
      expect(result.applied_weights["Flood Risk"], type).toBe(0.3);
      expect(result.scores.slope, type).toBe(0.5);
      expect(result.constraint?.constrained_ha, type).toBe(0);
      expect(Number.isFinite(result.total_score), type).toBe(true);
    }

    const [withData] = await sqlCoreData(db).zonesWithData({ zoneUnitIds: [4] });
    const odd = {
      ...withData,
      zoning_data: [{ ...withData.zoning_data[0], zoning_code: "constructor", area_ha: 100, flood_very_high_ha: 0, landslide_high_ha: 0 }],
    };
    const result = await service.calculate(odd, "commercial", null, [
      { ...(await sqlCoreData(db).criteria())[0], criteria_name: "__proto__" },
    ]);
    expect(result.scores.zoning).toBe(0);
    expect(result.constraint?.available_share).toBe(1);
    expect(Object.keys(result.applied_weights)).toEqual(["__proto__"]);
    expect(Object.getPrototypeOf(result.applied_weights)).toBe(Object.prototype);
  });

  it("reports a barangay without hazard data as Not Assessed instead of scoring it", async () => {
    const service = new SuitabilityScoreService(sqlCoreData(db));
    const zone = { ...(await zoneRow(4)), hazard_data: null, soil_data: null, zoning_data: [] };
    const result = await service.calculate(zone, "residential");

    expect(result).toMatchObject({
      analysis_type: "residential",
      use_subtype: null,
      scores: { flood: 0, slope: 0, liquefaction: 0, population: 0, saturation: 0, soil: 0, zoning: 0 },
      total_score: 0,
      total_pct: 0,
      suitability_level: "Not Assessed",
      assessed: false,
      constraint: { excluded: true, available_share: 0, available_area_ha: 0, constrained_ha: 609, reasons: { "No CLUP hazard data loaded": 609 } },
    });
    expect(result.criteria_breakdown["Flood Risk"]).toEqual({ score: 0, weight: 0.35, weighted: 0 });
    expect(result.applied_weights["Flood Risk"]).toBe(0.35);
    expect(Object.keys(result.applied_weights)).toHaveLength(7);
  });

  it("scores with the default weights and no constraints for an unknown analysis type", async () => {
    const service = new SuitabilityScoreService(sqlCoreData(db));
    const result = await service.calculate(await zoneRow(4), "tourism");
    expect(result.applied_weights["Flood Risk"]).toBe(0.3);
    expect(result.constraint?.excluded).toBe(false);
    expect(result.constraint?.constrained_ha).toBe(0);
  });
});

describe("calculateAll", () => {
  it("limits reforestation to the study area and reads the criteria once", async () => {
    const data = sqlCoreData(db);
    const service = new SuitabilityScoreService(data, new ReforestationStudyArea(data));
    const results = await service.calculateAll("reforestation");
    expect(results.map((r) => r.zone.zone_unit_id)).toEqual([4, 11]);
    expect(data.calls.criteria).toBe(1);
  });

  it("covers all 40 barangays for the other land uses, highest score first", async () => {
    const service = new SuitabilityScoreService(sqlCoreData(db));
    const results = await service.calculateAll("agricultural", "rice");
    expect(results).toHaveLength(40);
    expect(results[0].use_subtype).toBe("rice");
    for (let i = 1; i < results.length; i++) {
      expect(results[i - 1].total_score).toBeGreaterThanOrEqual(results[i].total_score);
    }
  });
});
