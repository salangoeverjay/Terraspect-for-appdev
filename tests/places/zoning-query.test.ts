import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { zoningQuery } from "@/lib/places/zoning-query";
import { seededDatabase } from "../helpers/pglite";
import { fixture, sqlPlacesSource } from "./sql-places-data";

let db: PGlite;

beforeAll(async () => {
  db = await seededDatabase();
});

afterAll(async () => {
  await db.close();
});

/** The query string the screen sends for a fixture's query (arrays as `name[]=`). */
function searchParams(query: Record<string, unknown>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) {
      value.forEach((item) => params.append(`${key}[]`, String(item)));
    } else {
      params.set(key, String(value));
    }
  }
  return params;
}

const run = (query: string) => zoningQuery(sqlPlacesSource(db), new URLSearchParams(query));

const zoningFixtures: string[] = JSON.parse(readFileSync("tests/fixtures/laravel/index.json", "utf8"))
  .fixtures.map((entry: { file: string }) => entry.file)
  .filter((file: string) => file.startsWith("zoning__query"));

describe("GET /api/zoning/query fixtures", () => {
  it("covers every zoning fixture", () => {
    expect(zoningFixtures).toHaveLength(8);
  });

  for (const file of zoningFixtures) {
    it(`equals ${file}`, async () => {
      const golden = await fixture(file);
      const result = await zoningQuery(sqlPlacesSource(db), searchParams(golden.request.query));
      expect(result.status).toBe(golden.status);
      expect(result.body).toStrictEqual(golden.body);
    });
  }

  it("reads indexed array keys (zones[0]=) the same as zones[]=", async () => {
    const golden = await fixture("zoning__query__zones-C+GC__hazard-any.json");
    expect((await run("zones[0]=C&zones[1]=GC&hazard=any")).body).toStrictEqual(golden.body);
  });
});

describe("GET /api/zoning/query validation (Laravel's messages)", () => {
  it("rejects a scalar zones value: it must be an array", async () => {
    expect(await run("zones=PA")).toStrictEqual({
      status: 422,
      body: { message: "The zones field must be an array.", errors: { zones: ["The zones field must be an array."] } },
    });
  });

  it("treats empty values as absent (ConvertEmptyStringsToNull) and trims strings", async () => {
    const result = await run("zones=&hazard=&min_area_ha=&barangays=");
    const golden = await fixture("zoning__query.json");
    expect(result.body).toStrictEqual(golden.body);

    const trimmed = await run("zones[]=%20MG%20&hazard=%20any");
    expect(trimmed.body).toStrictEqual((await fixture("zoning__query__zones-MG__hazard-any.json")).body);
  });

  // Checked against the live Laravel site: `exists` is skipped once barangays.0 failed `integer`
  it("lists every failure in rule order, zones.* and barangays.* after the plain fields", async () => {
    const result = await run("zones[]=XX&zones[]=&barangays[]=abc&barangays[]=9999&barangays[]=12&hazard=bogus&min_area_ha=-1");
    expect(result).toStrictEqual({
      status: 422,
      body: {
        message: "The selected hazard is invalid. (and 6 more errors)",
        errors: {
          hazard: ["The selected hazard is invalid."],
          min_area_ha: ["The min area ha field must be at least 0."],
          "zones.0": ["The selected zones.0 is invalid."],
          "zones.1": ["The zones.1 field must be a string.", "The selected zones.1 is invalid."],
          "barangays.0": ["The barangays.0 field must be an integer."],
          "barangays.1": ["The selected barangays.1 is invalid."],
        },
      },
    });
  });

  it("rejects a non-numeric minimum area", async () => {
    expect(await run("min_area_ha=lots")).toStrictEqual({
      status: 422,
      body: { message: "The min area ha field must be a number.", errors: { min_area_ha: ["The min area ha field must be a number."] } },
    });
  });

  it("keeps the barangay ids as the strings that were sent, and filters on them", async () => {
    const result = await run("barangays[]=%2B12&hazard=landslide&zones[]=PA&min_area_ha=1");
    const body = result.body as { data: { filters: { barangays: string[] }; rows: unknown[] } };
    expect(result.status).toBe(200);
    expect(body.data.filters.barangays).toEqual(["+12"]);
    expect(body.data.rows).toHaveLength(1);
  });

  it("returns an assoc array of zones as an object, as PHP would encode it", async () => {
    const result = await run("zones[a]=MG");
    const body = result.body as { data: { filters: { zones: unknown }; rows: unknown[] } };
    expect(body.data.filters.zones).toEqual({ a: "MG" });
    expect(body.data.rows.length).toBeGreaterThan(0);
  });
});
