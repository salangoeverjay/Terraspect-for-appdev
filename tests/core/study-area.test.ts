import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReforestationStudyArea } from "@/lib/core/study-area";
import { seededDatabase, sqlCoreData } from "../helpers/pglite";

let db: PGlite;

beforeAll(async () => {
  db = await seededDatabase();
});

afterAll(async () => {
  await db.close();
});

describe("ReforestationStudyArea", () => {
  it("applies only to the reforestation analysis", () => {
    const area = new ReforestationStudyArea(sqlCoreData(db));
    expect(ReforestationStudyArea.ANALYSIS_TYPE).toBe("reforestation");
    expect(area.appliesTo("reforestation")).toBe(true);
    for (const type of ["commercial", "residential", "industrial", "agricultural", "Reforestation", "", null, undefined]) {
      expect(area.appliesTo(type)).toBe(false);
    }
  });

  it("covers the barangays with mapped sites: zones 4 and 11, not 12", async () => {
    const area = new ReforestationStudyArea(sqlCoreData(db));
    expect(await area.zoneIds()).toEqual([4, 11]);
    expect(await area.names()).toEqual(["J.P. Laurel", "San Pedro"]);
    expect(await area.contains(4)).toBe(true);
    expect(await area.contains(11)).toBe(true);
    expect(await area.contains(12)).toBe(false);
    expect((await area.zones()).map((z) => z.unit_name)).toEqual(["J.P. Laurel", "San Pedro"]);
  });

  it("includes every barangay for other land uses and only the study area for reforestation", async () => {
    const area = new ReforestationStudyArea(sqlCoreData(db));
    expect(await area.includes("commercial", 12)).toBe(true);
    expect(await area.includes(null, 12)).toBe(true);
    expect(await area.includes("reforestation", 12)).toBe(false);
    expect(await area.includes("reforestation", 4)).toBe(true);
  });

  it("describes the study area with the text Laravel returns", async () => {
    const fixture = JSON.parse(readFileSync("tests/fixtures/laravel/suitability__rankings__analysis_type-reforestation.json", "utf8"));
    const area = new ReforestationStudyArea(sqlCoreData(db));
    expect(await area.description()).toBe(fixture.body.study_area.note);
  });

  it("says so when no barangay has a site", async () => {
    const area = new ReforestationStudyArea({ zonesWithReforestationSites: async () => [] });
    expect(await area.description()).toBe("No barangay has a mapped reforestation or mangrove site yet.");
    expect(await area.contains(4)).toBe(false);
  });

  it("reads the zones once per instance", async () => {
    const data = sqlCoreData(db);
    const area = new ReforestationStudyArea(data);
    await area.zoneIds();
    await area.names();
    await area.contains(4);
    await area.description();
    expect(data.calls.zonesWithReforestationSites).toBe(1);
  });
});
