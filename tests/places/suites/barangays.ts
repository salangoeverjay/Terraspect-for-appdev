import { describe, expect, it } from "vitest";
import { barangayIndex, barangayProfile } from "@/lib/places/barangays";
import { fixture } from "../sql-places-data";
import { ctx } from "../context";

describe("GET /api/barangays", () => {
  it("equals the Laravel fixture", async () => {
    const golden = await fixture("barangays.json");
    const result = await barangayIndex(ctx.source());
    expect(result.status).toBe(golden.status);
    expect(result.body).toStrictEqual(golden.body);
  });
});

describe("GET /api/barangays/[id]/profile", () => {
  for (const file of ["barangays__1__profile.json", "barangays__20__profile.json", "barangays__9999__profile.json"]) {
    it(`equals ${file}`, async () => {
      const golden = await fixture(file);
      const id = golden.request.path.split("/")[2];
      const result = await barangayProfile(ctx.source(), id, golden.request.path);
      expect(result.status).toBe(golden.status);
      expect(result.body).toStrictEqual(golden.body);
    });
  }

  it("answers a non-numeric id like Laravel's whereNumber route constraint (route not found)", async () => {
    const result = await barangayProfile(ctx.source(), "abc", "/barangays/abc/profile");
    expect(result).toStrictEqual({ status: 404, body: { message: "The route barangays/abc/profile could not be found." } });
  });

  it("finds a zero-padded numeric id as its integer, like PHP's int parameter", async () => {
    const result = await barangayProfile(ctx.source(), "0001", "/barangays/0001/profile");
    expect(result.status).toBe(200);
    expect((result.body as { data: { zone_unit_id: number } }).data.zone_unit_id).toBe(1);
  });

  it("lists a study-area barangay's sites by id and assesses reforestation there", async () => {
    const result = await barangayProfile(ctx.source(), "4", "/barangays/4/profile");
    expect(result.status).toBe(200);
    const data = (result.body as { data: Record<string, unknown> }).data;
    const sites = data.reforestation_sites as Record<string, unknown>[];
    const expected = await ctx.db.query<{ row: Record<string, unknown> }>(
      `select jsonb_build_object('name', name, 'status', status, 'year', year, 'adopter', adopter,
         'area_ha', area_ha::float8, 'mangrove_zone_share', mangrove_zone_share::float8) as row
       from reforestation_sites where zone_unit_id = 4 order by id`,
    );
    expect(sites).toStrictEqual(expected.rows.map((r) => r.row));
    expect(sites.length).toBeGreaterThan(0);

    const reforestation = (data.suitability as Record<string, Record<string, unknown>>).reforestation;
    expect(Object.keys(reforestation)).toEqual(["pct", "level", "excluded", "available_area_ha", "main_constraint"]);
    expect(data.restrictions).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: "Mangrove site" })]),
    );
  });
});
