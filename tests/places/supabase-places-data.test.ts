import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { createPlacesSource, createSupabasePlacesData } from "@/lib/places/data";

type Step = [method: string, ...args: unknown[]];
type Answer = { data: unknown; error: { message: string } | null; count?: number | null };

/** A stand-in for supabase-js: records each query chain and answers it with canned PostgREST rows. */
function stubClient(answer: (table: string, steps: Step[]) => Answer) {
  const queries: { table: string; steps: Step[] }[] = [];
  const client = {
    auth: {},
    rpc(name: string, ...args: unknown[]) {
      const steps: Step[] = [["rpc", name, ...args]];
      queries.push({ table: `rpc:${name}`, steps });
      return Promise.resolve(answer(`rpc:${name}`, steps));
    },
    from(table: string) {
      const steps: Step[] = [];
      queries.push({ table, steps });
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "order", "in", "eq", "neq", "limit"]) {
        builder[method] = (...args: unknown[]) => (steps.push([method, ...args]), builder);
      }
      builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(answer(table, steps)).then(resolve, reject);
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, queries };
}

describe("createSupabasePlacesData", () => {
  it("lists barangays by name", async () => {
    const { client, queries } = stubClient(() => ({ data: [{ zone_unit_id: 12, unit_name: "A.O. Floirendo" }], error: null }));
    expect(await createSupabasePlacesData(client).barangayList()).toEqual([{ zone_unit_id: 12, unit_name: "A.O. Floirendo" }]);
    expect(queries).toEqual([
      {
        table: "zone_units",
        steps: [
          ["select", "zone_unit_id, unit_name, unit_type, settlement_tier, total_area_ha"],
          ["order", "unit_name"],
        ],
      },
    ]);
  });

  it("reads a profile with its relations sorted by id, restrictions in pivot order", async () => {
    const { client, queries } = stubClient(() => ({
      data: [
        {
          zone_unit_id: 4,
          unit_name: "J.P. Laurel",
          zone_hazard_data: [{ id: 9 }, { id: 4 }],
          zone_soil_data: [],
          zone_zoning_data: [{ id: 7, zoning_code: "MG" }, { id: 2, zoning_code: "C" }],
          zone_restrictions: [
            { id: 30, environmental_restrictions: { restriction_id: 5, restriction_name: "Mangrove Reforestation Sites" } },
            { id: 3, environmental_restrictions: { restriction_id: 1, restriction_name: "Mangrove Sub-Zone" } },
          ],
          reforestation_sites: [{ id: 2, name: "B" }, { id: 1, name: "A" }],
        },
      ],
      error: null,
    }));

    expect(await createSupabasePlacesData(client).zoneProfile(4)).toEqual({
      zone_unit_id: 4,
      unit_name: "J.P. Laurel",
      hazard_data: { id: 4 },
      soil_data: null,
      zoning_data: [{ id: 2, zoning_code: "C" }, { id: 7, zoning_code: "MG" }],
      restrictions: [
        { restriction_id: 1, restriction_name: "Mangrove Sub-Zone" },
        { restriction_id: 5, restriction_name: "Mangrove Reforestation Sites" },
      ],
      reforestation_sites: [{ id: 1, name: "A" }, { id: 2, name: "B" }],
    });
    expect(queries[0]).toEqual({
      table: "zone_units",
      steps: [
        ["select", "*, zone_hazard_data(*), zone_soil_data(*), zone_zoning_data(*), zone_restrictions(id, environmental_restrictions(*)), reforestation_sites(*)"],
        ["eq", "zone_unit_id", 4],
        ["limit", 1],
      ],
    });
  });

  it("answers null for a missing zone", async () => {
    const { client } = stubClient(() => ({ data: [], error: null }));
    expect(await createSupabasePlacesData(client).zoneProfile(9999)).toBeNull();
  });

  it("filters zoning rows only by the filters given and flattens the barangay name", async () => {
    const { client, queries } = stubClient(() => ({ data: [{ id: 1, zone_unit_id: 12, zoning_code: "PA", zone_units: { unit_name: "A.O. Floirendo" } }], error: null }));
    const data = createSupabasePlacesData(client);

    expect(await data.zoningRows({ zones: [], barangays: [] })).toEqual([{ id: 1, zone_unit_id: 12, zoning_code: "PA", unit_name: "A.O. Floirendo" }]);
    await data.zoningRows({ zones: ["PA"], barangays: [12] });

    expect(queries.map((q) => q.steps)).toEqual([
      [
        ["select", "*, zone_units(unit_name)"],
        ["neq", "zoning_code", "NONE"],
        ["order", "id"],
      ],
      [
        ["select", "*, zone_units(unit_name)"],
        ["neq", "zoning_code", "NONE"],
        ["order", "id"],
        ["in", "zoning_code", ["PA"]],
        ["in", "zone_unit_id", [12]],
      ],
    ]);
  });

  it("checks zone ids, skipping the query when there are none", async () => {
    const { client, queries } = stubClient(() => ({ data: [{ zone_unit_id: 12 }], error: null }));
    const data = createSupabasePlacesData(client);
    expect(await data.existingZoneIds([])).toEqual([]);
    expect(queries).toHaveLength(0);
    expect(await data.existingZoneIds([12, 9999])).toEqual([12]);
    expect(queries[0].steps).toEqual([
      ["select", "zone_unit_id"],
      ["in", "zone_unit_id", [12, 9999]],
    ]);
  });

  it("reads zones with hazard data (inner join) and restrictions with their barangays", async () => {
    const { client, queries } = stubClient((table) =>
      table === "zone_units"
        ? { data: [{ zone_unit_id: 17, unit_name: "Dapco", unit_type: "Rural", zone_hazard_data: [{ id: 3 }, { id: 1 }] }], error: null }
        : {
            data: [
              {
                restriction_id: 2,
                restriction_name: "Forest",
                zone_restrictions: [
                  { id: 8, zone_units: { unit_name: "Tagpore" } },
                  { id: 6, zone_units: { unit_name: "Kiotoy" } },
                ],
              },
            ],
            error: null,
          },
    );
    const data = createSupabasePlacesData(client);

    expect(await data.zonesWithHazard()).toEqual([{ zone_unit_id: 17, unit_name: "Dapco", unit_type: "Rural", hazard_data: { id: 1 } }]);
    expect(await data.restrictionsWithZones()).toEqual([{ restriction_id: 2, restriction_name: "Forest", zone_names: ["Kiotoy", "Tagpore"] }]);
    expect(queries.map((q) => [q.table, q.steps])).toEqual([
      ["zone_units", [["select", "zone_unit_id, unit_name, unit_type, zone_hazard_data!inner(*)"], ["order", "unit_name"]]],
      ["environmental_restrictions", [["select", "*, zone_restrictions(id, zone_units(unit_name))"], ["order", "restriction_id"]]],
    ]);
  });

  it("reads hazard rows, true mangroves and counts, the report count through active_report_count()", async () => {
    const { client, queries } = stubClient((table) =>
      table === "rpc:active_report_count" ? { data: 3, error: null } : table === "zone_units" ? { data: null, error: null, count: 40 } : { data: [{ id: 1 }], error: null },
    );
    const data = createSupabasePlacesData(client);

    expect(await data.hazardRows()).toEqual([{ id: 1 }]);
    expect(await data.trueMangroveSpecies()).toEqual([{ id: 1 }]);
    expect(await data.activeReportCount()).toBe(3);
    expect(await data.zoneCount()).toBe(40);
    expect(queries.map((q) => [q.table, q.steps])).toEqual([
      ["zone_hazard_data", [["select", "*"], ["order", "id"]]],
      ["mangrove_species", [["select", "*"], ["eq", "category", "true_mangrove"], ["order", "list_order"]]],
      ["rpc:active_report_count", [["rpc", "active_report_count"]]],
      ["zone_units", [["select", "zone_unit_id", { count: "exact", head: true }]]],
    ]);
  });

  it("reads a bigint count returned as a string", async () => {
    const { client } = stubClient(() => ({ data: "12", error: null }));
    expect(await createSupabasePlacesData(client).activeReportCount()).toBe(12);
  });

  it("throws Supabase errors", async () => {
    const { client } = stubClient(() => ({ data: null, error: { message: "permission denied" }, count: null }));
    await expect(createSupabasePlacesData(client).barangayList()).rejects.toThrow("permission denied");
    await expect(createSupabasePlacesData(client).zoneCount()).rejects.toThrow("permission denied");
    await expect(createSupabasePlacesData(client).activeReportCount()).rejects.toThrow("permission denied");
  });

  it("combines the core and places reads", () => {
    const { client } = stubClient(() => ({ data: [], error: null }));
    const source = createPlacesSource(client);
    expect(typeof source.criteria).toBe("function");
    expect(typeof source.zonesWithReforestationSites).toBe("function");
    expect(typeof source.barangayList).toBe("function");
  });
});
