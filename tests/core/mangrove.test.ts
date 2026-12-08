import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MangroveRecommendationService, PLANTING_RULES, SITE_DATA_NEEDED } from "@/lib/core/mangrove";
import type { ZoneUnit } from "@/lib/core/types";
import { seededDatabase, sqlCoreData } from "../helpers/pglite";

let db: PGlite;

beforeAll(async () => {
  db = await seededDatabase();
});

afterAll(async () => {
  await db.close();
});

async function zoneRow(zoneUnitId: number): Promise<ZoneUnit> {
  return (await db.query<ZoneUnit>("select * from zone_units where zone_unit_id = $1", [zoneUnitId])).rows[0];
}

describe("MangroveRecommendationService.forZone", () => {
  for (const zoneUnitId of [4, 11]) {
    it(`returns the mangrove block of the live /reforestation/${zoneUnitId}/match response`, async () => {
      const fixture = JSON.parse(readFileSync(`tests/fixtures/laravel/reforestation__${zoneUnitId}__match.json`, "utf8"));
      const service = new MangroveRecommendationService(sqlCoreData(db));
      const result = await service.forZone(await zoneRow(zoneUnitId));

      expect(result).toStrictEqual(fixture.body.mangrove);
      expect(Object.keys(result)).toEqual(Object.keys(fixture.body.mangrove));
    });
  }

  it("groups species by tidal zone, seaward to back mangrove, leaving out empty zones", async () => {
    const service = new MangroveRecommendationService({
      mangroveSpecies: async () => [
        { id: 7, list_order: 1, local_name: "Nipa", scientific_name: "Nypa fruticans", family: "Arecaceae", category: "true_mangrove", iucn_status: "Least concern", habit: "Palm", tidal_zone: "riverine", zone_note: null, source: "Test source" },
        { id: 8, list_order: 2, local_name: "Miapi", scientific_name: "Avicennia marina", family: "Avicenniaceae", category: "associate", iucn_status: "Endangered", habit: "Tree", tidal_zone: "seaward", zone_note: null, source: "Other" },
      ],
    });
    const result = await service.forZone({ unit_name: "Test", dominant_soil_type: null });

    expect(result.zones.map((z) => z.key)).toEqual(["seaward", "riverine"]);
    expect(result.conservation_priority.map((s) => s.id)).toEqual([8]);
    expect(result.source).toBe("Test source");
    expect(result.species[1].category_label).toBe("Mangrove associate");
    expect(result.planting_rules).toEqual(PLANTING_RULES);
    expect(result.site_data_needed).toEqual(SITE_DATA_NEEDED);
  });

  it("labels an unknown category or tidal zone with its own value, even an Object.prototype name", async () => {
    const service = new MangroveRecommendationService({
      mangroveSpecies: async () => [
        { id: 1, list_order: 1, local_name: "X", scientific_name: "X x", family: "F", category: "constructor", iucn_status: "Least concern", habit: "Tree", tidal_zone: "toString", zone_note: null, source: "S" },
      ],
    });
    const result = await service.forZone({ unit_name: "Test", dominant_soil_type: null });
    expect(result.species[0].category_label).toBe("constructor");
    expect(result.species[0].tidal_zone_label).toBe("toString");
    expect(result.zones).toEqual([]);
  });

  it("has no source when there are no species", async () => {
    const service = new MangroveRecommendationService({ mangroveSpecies: async () => [] });
    const result = await service.forZone({ unit_name: "Test", dominant_soil_type: "Matina Clay Loam" });
    expect(result.source).toBeNull();
    expect(result.zones).toEqual([]);
    expect(result.adjacent_soil.dominant).toBe("Matina Clay Loam");
  });
});
