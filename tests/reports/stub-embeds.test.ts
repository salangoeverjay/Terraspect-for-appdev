import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createSupabaseCoreData } from "@/lib/core/supabase-data";
import { seededDatabase, sqlCoreData } from "../helpers/pglite";
import { pgliteSupabase } from "../admin/support/pglite-supabase";

let db: PGlite;
beforeAll(async () => {
  db = await seededDatabase();
}, 60_000);
afterAll(async () => {
  await db.close();
});

// The report routes read the core data through supabase-js; the stub must answer the core's
// embedded selects like PostgREST, so the route tests can use the real Supabase data source.
it("answers the core data source's embedded selects like the SQL reference source", async () => {
  const viaStub = createSupabaseCoreData(pgliteSupabase(db, null));
  const reference = sqlCoreData(db);
  expect(await viaStub.criteria()).toEqual(await reference.criteria());
  expect(await viaStub.zonesWithData()).toEqual(await reference.zonesWithData());
  expect(await viaStub.zonesWithData({ zoneUnitIds: [4, 11] })).toEqual(await reference.zonesWithData({ zoneUnitIds: [4, 11] }));
  expect(await viaStub.zoneRelations(4)).toEqual(await reference.zoneRelations(4));
  expect(await viaStub.zonesWithReforestationSites()).toEqual(await reference.zonesWithReforestationSites());
  expect(await viaStub.mangroveSpecies()).toEqual(await reference.mangroveSpecies());
});
