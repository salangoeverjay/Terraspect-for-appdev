// The Supabase-backed SuitabilityStore: the PostgREST queries it sends and how it reads the answers.
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { SuitabilityCriterion } from "@/lib/core/types";
import { createSupabaseSuitabilityStore, type NewSuitabilityAnalysis } from "@/lib/suitability/store";

type Step = [method: string, ...args: unknown[]];
type Answer = { data: unknown; error: { message: string } | null; count?: number | null };

/** A stand-in for supabase-js: records each query chain and answers it with canned PostgREST rows. */
function stubClient(answer: (table: string, steps: Step[]) => Answer) {
  const queries: { table: string; steps: Step[] }[] = [];
  const client = {
    auth: {},
    from(table: string) {
      const steps: Step[] = [];
      queries.push({ table, steps });
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "order", "eq", "limit", "maybeSingle", "insert", "upsert"]) {
        builder[method] = (...args: unknown[]) => (steps.push([method, ...args]), builder);
      }
      builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        Promise.resolve(answer(table, steps)).then(resolve, reject);

      return builder;
    },
  };

  return { client: client as unknown as SupabaseClient, queries };
}

const CRITERION: SuitabilityCriterion = {
  criteria_id: 1,
  criteria_name: "Flood Risk",
  default_weight: 0.3,
  commercial_weight: 0.25,
  residential_weight: 0.35,
  industrial_weight: 0.3,
  agricultural_weight: 0.15,
  reforestation_weight: 0.15,
  description: null,
};

describe("createSupabaseSuitabilityStore", () => {
  it("reads zones by name with only their latest analysis embedded", async () => {
    const { client, queries } = stubClient(() => ({
      data: [
        { zone_unit_id: 12, unit_name: "A.O. Floirendo", suitability_analyses: [{ analysis_id: 160, analysis_type: "agricultural" }] },
        { zone_unit_id: 14, unit_name: "Buenavista", suitability_analyses: [] },
      ],
      error: null,
    }));

    const zones = await createSupabaseSuitabilityStore(client).zonesWithLatestAnalysis();

    expect(queries).toEqual([
      {
        table: "zone_units",
        steps: [
          ["select", "*, suitability_analyses(analysis_id, analysis_type, total_score, suitability_level, date_created)"],
          ["order", "unit_name"],
          ["order", "analysis_id", { referencedTable: "suitability_analyses", ascending: false }],
          ["limit", 1, { referencedTable: "suitability_analyses" }],
        ],
      },
    ]);
    expect(zones).toEqual([
      { zone_unit_id: 12, unit_name: "A.O. Floirendo", latest_analysis: { analysis_id: 160, analysis_type: "agricultural" } },
      { zone_unit_id: 14, unit_name: "Buenavista", latest_analysis: null },
    ]);
  });

  it("reads one analysis with its zone, or null", async () => {
    const { client, queries } = stubClient((_table, steps) =>
      steps.some(([method, , value]) => method === "eq" && value === 4)
        ? { data: { analysis_id: 4, zone_units: { zone_unit_id: 16, unit_name: "Consolacion", unit_type: "Rural" } }, error: null }
        : { data: null, error: null },
    );
    const store = createSupabaseSuitabilityStore(client);

    expect(await store.findAnalysis(4)).toEqual({ analysis_id: 4, zone_unit: { zone_unit_id: 16, unit_name: "Consolacion", unit_type: "Rural" } });
    expect(await store.findAnalysis(9999)).toBeNull();
    expect(queries[0].steps).toEqual([
      ["select", "*, zone_units(zone_unit_id, unit_name, unit_type)"],
      ["eq", "analysis_id", 4],
      ["maybeSingle"],
    ]);
  });

  it("inserts analyses in one statement and pairs the returned ids with the rows by zone_unit_id", async () => {
    // Returned out of order, ids not ascending in row order: the pairing must not rely on either
    const { client, queries } = stubClient(() => ({
      data: [
        { analysis_id: 170, zone_unit_id: 11 },
        { analysis_id: 175, zone_unit_id: 3 },
        { analysis_id: 171, zone_unit_id: 4 },
      ],
      error: null,
    }));
    const rows = [{ zone_unit_id: 4 }, { zone_unit_id: 11 }, { zone_unit_id: 3 }] as NewSuitabilityAnalysis[];

    expect(await createSupabaseSuitabilityStore(client).insertAnalyses(rows)).toEqual([171, 170, 175]);
    expect(queries).toEqual([{ table: "suitability_analyses", steps: [["insert", rows], ["select", "analysis_id, zone_unit_id"]] }]);
    expect(await createSupabaseSuitabilityStore(client).insertAnalyses([])).toEqual([]);
  });

  it("refuses to guess when the insert does not return a row for every zone", async () => {
    const { client } = stubClient(() => ({ data: [{ analysis_id: 170, zone_unit_id: 11 }], error: null }));
    const rows = [{ zone_unit_id: 4 }, { zone_unit_id: 11 }] as NewSuitabilityAnalysis[];

    await expect(createSupabaseSuitabilityStore(client).insertAnalyses(rows)).rejects.toThrow("The insert returned no analysis for zone unit 4.");
  });

  it("counts the criteria with a head request", async () => {
    const { client, queries } = stubClient(() => ({ data: null, error: null, count: 7 }));

    expect(await createSupabaseSuitabilityStore(client).criteriaCount()).toBe(7);
    expect(queries[0]).toEqual({ table: "suitability_criteria", steps: [["select", "*", { count: "exact", head: true }]] });
  });

  it("writes a weight column as one upsert of the full rows, with updated_at", async () => {
    const { client, queries } = stubClient(() => ({ data: null, error: null }));

    await createSupabaseSuitabilityStore(client).updateCriteriaWeights(
      [{ criterion: CRITERION, values: { commercial_weight: 0.4, default_weight: 0.4 } }],
      "2026-12-08T00:00:00.000Z",
    );

    expect(queries).toEqual([
      {
        table: "suitability_criteria",
        steps: [
          [
            "upsert",
            [{ ...CRITERION, commercial_weight: 0.4, default_weight: 0.4, updated_at: "2026-12-08T00:00:00.000Z" }],
            { onConflict: "criteria_id" },
          ],
        ],
      },
    ]);
  });

  it("throws the Supabase error message", async () => {
    const { client } = stubClient(() => ({ data: null, error: { message: "permission denied for table suitability_analyses" } }));

    await expect(createSupabaseSuitabilityStore(client).zonesByName()).rejects.toThrow("permission denied for table suitability_analyses");
    await expect(createSupabaseSuitabilityStore(client).findZone(4)).rejects.toThrow("permission denied");
  });
});
