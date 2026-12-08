import type { PGlite } from "@electric-sql/pglite";
import { describe, beforeAll, expect, it } from "vitest";
import { createSupabaseCoreData } from "@/lib/core/supabase-data";
import { sqlCoreData } from "../helpers/pglite";
import { pgliteSupabase } from "../admin/support/pglite-supabase";

/** Run by tests/admin/admin-reports.test.ts on its shared PGlite database (see there). */
export function stubEmbedsSuite(getDb: () => PGlite): void {
  describe("PGlite Supabase stub", () => {
    let db: PGlite;
    beforeAll(async () => {
      db = getDb();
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
  });
}
