import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { MangroveRecommendationService } from "@/lib/core/mangrove";
import { ReforestationStudyArea } from "@/lib/core/study-area";
import { createSupabaseCoreData, resolveDataSource, zoneWithDataFromRow } from "@/lib/core/supabase-data";

type Step = [method: string, ...args: unknown[]];

/** A stand-in for supabase-js: records each query chain and answers it with canned PostgREST rows. */
function stubClient(answer: (table: string, steps: Step[]) => { data: unknown; error: { message: string } | null }) {
  const queries: { table: string; steps: Step[] }[] = [];
  const client = {
    auth: {},
    from(table: string) {
      const steps: Step[] = [];
      queries.push({ table, steps });
      const builder = {
        select: (...args: unknown[]) => (steps.push(["select", ...args]), builder),
        order: (...args: unknown[]) => (steps.push(["order", ...args]), builder),
        in: (...args: unknown[]) => (steps.push(["in", ...args]), builder),
        eq: (...args: unknown[]) => (steps.push(["eq", ...args]), builder),
        limit: (...args: unknown[]) => (steps.push(["limit", ...args]), builder),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(answer(table, steps)).then(resolve, reject),
      };
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, queries };
}

const ZONE = { zone_unit_id: 4, unit_name: "J.P. Laurel", total_area_ha: 609, dominant_soil_type: "San Manuel Silty Clay Loam" };

describe("createSupabaseCoreData", () => {
  it("reads zones with their relations, hazard data required, flattening PostgREST's embedded arrays", async () => {
    const { client, queries } = stubClient(() => ({
      data: [
        {
          ...ZONE,
          zone_hazard_data: [{ id: 4, zone_unit_id: 4, flood_high_ha: 10 }],
          zone_soil_data: [],
          zone_zoning_data: [
            { id: 9, zone_unit_id: 4, zoning_code: "MG" },
            { id: 2, zone_unit_id: 4, zoning_code: "C" },
          ],
        },
      ],
      error: null,
    }));

    const zones = await createSupabaseCoreData(client).zonesWithData({ zoneUnitIds: [4, 11] });

    expect(queries).toEqual([
      {
        table: "zone_units",
        steps: [
          ["select", "*, zone_hazard_data!inner(*), zone_soil_data(*), zone_zoning_data(*)"],
          ["order", "zone_unit_id"],
          ["in", "zone_unit_id", [4, 11]],
        ],
      },
    ]);
    expect(zones).toEqual([
      {
        ...ZONE,
        hazard_data: { id: 4, zone_unit_id: 4, flood_high_ha: 10 },
        soil_data: null,
        zoning_data: [
          { id: 2, zone_unit_id: 4, zoning_code: "C" },
          { id: 9, zone_unit_id: 4, zoning_code: "MG" },
        ],
      },
    ]);
    expect(zones[0]).not.toHaveProperty("zone_hazard_data");
  });

  it("reads one zone's relations, the criteria and the mangrove species in order", async () => {
    const { client, queries } = stubClient((table) => ({
      data: table === "zone_units" ? [{ ...ZONE, zone_hazard_data: [], zone_soil_data: [{ id: 1 }], zone_zoning_data: [] }] : [{ id: 1 }],
      error: null,
    }));
    const data = createSupabaseCoreData(client);

    expect(await data.zoneRelations(4)).toEqual({ hazard_data: null, soil_data: { id: 1 }, zoning_data: [] });
    await data.criteria();
    await data.mangroveSpecies();

    expect(queries).toEqual([
      {
        table: "zone_units",
        steps: [["select", "*, zone_hazard_data(*), zone_soil_data(*), zone_zoning_data(*)"], ["eq", "zone_unit_id", 4], ["limit", 1]],
      },
      { table: "suitability_criteria", steps: [["select", "*"], ["order", "criteria_id"]] },
      { table: "mangrove_species", steps: [["select", "*"], ["order", "list_order"]] },
    ]);
  });

  it("reads the study area zones (with at least one site) by name, without the embedded sites", async () => {
    const { client, queries } = stubClient(() => ({ data: [{ ...ZONE, reforestation_sites: [{ id: 1 }, { id: 2 }] }], error: null }));
    const area = new ReforestationStudyArea(client);

    expect(await area.zones()).toEqual([ZONE]);
    expect(queries[0]).toEqual({ table: "zone_units", steps: [["select", "*, reforestation_sites!inner(id)"], ["order", "unit_name"]] });
  });

  it("throws the Supabase error message", async () => {
    const { client } = stubClient(() => ({ data: null, error: { message: "permission denied for table mangrove_species" } }));
    await expect(new MangroveRecommendationService(client).forZone(ZONE)).rejects.toThrow("permission denied for table mangrove_species");
  });
});

describe("resolveDataSource", () => {
  it("wraps a Supabase client and passes a data source through", () => {
    const { client } = stubClient(() => ({ data: [], error: null }));
    const wrapped = resolveDataSource<{ criteria: () => unknown }>(client);
    expect(typeof wrapped.criteria).toBe("function");

    const source = { mangroveSpecies: async () => [] };
    expect(resolveDataSource(source)).toBe(source);
  });
});

describe("zoneWithDataFromRow", () => {
  it("accepts a to-one embed as an object", () => {
    const zone = zoneWithDataFromRow({ ...ZONE, zone_hazard_data: { id: 3 } as never, zone_soil_data: null, zone_zoning_data: null });
    expect(zone.hazard_data).toEqual({ id: 3 });
    expect(zone.soil_data).toBeNull();
    expect(zone.zoning_data).toEqual([]);
  });
});
