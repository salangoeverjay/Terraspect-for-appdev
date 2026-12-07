import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/admin/species/route";
import { DELETE, PUT } from "@/app/api/admin/species/[id]/route";
import { actAs, PLANNER, VIEWER } from "./support/auth-mock";

/** Run by tests/admin/admin-reports.test.ts on its shared PGlite database (see there). */
export function speciesSuite(getDb: () => PGlite): void {
  describe("Admin > Species", () => {
    let db: PGlite;

    beforeAll(async () => {
      db = getDb();
    });

    const BASE = "http://localhost/api/admin/species";
    const json = (method: string, path: string, body?: unknown) =>
      new Request(`${BASE}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "Content-Type": "application/json" } });
    const ctx = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });

    const VALID = {
      local_name: "Pagatpat",
      scientific_name: "Sonneratia testensis",
      family: "Lythraceae",
      category: "true_mangrove",
      iucn_status: "Least Concern",
      habit: "Tree",
      tidal_zone: "seaward",
      zone_note: null,
      source: "Pototan et al. (2017)",
    };

    describe("Admin > Species roles", () => {
      it("refuses signed-out visitors (401) and viewers (403) on every route", async () => {
        for (const [user, status] of [
          [null, 401],
          [VIEWER, 403],
        ] as const) {
          actAs(db, user);
          expect((await GET()).status).toBe(status);
          expect((await POST(json("POST", "", VALID))).status).toBe(status);
          expect((await PUT(json("PUT", "/1", VALID), ctx(1))).status).toBe(status);
          expect((await DELETE(json("DELETE", "/1"), ctx(1))).status).toBe(status);
        }
      });
    });

    describe("Admin > Species", () => {
      it("lists the 18 species in list order", async () => {
        actAs(db, PLANNER);
        const list = (await (await GET()).json()) as { list_order: number }[];
        expect(list).toHaveLength(18);
        expect(list.map((s) => s.list_order)).toEqual([...list.map((s) => s.list_order)].sort((a, b) => a - b));
      });

      it("validates with Laravel's messages, including the unique scientific name", async () => {
        actAs(db, PLANNER);
        const { rows } = await db.query<{ id: number; scientific_name: string }>("select id::int, scientific_name from mangrove_species order by list_order limit 2");

        const res = await POST(json("POST", "", { ...VALID, scientific_name: rows[0].scientific_name, category: "palm", tidal_zone: "deep sea", habit: "x".repeat(51) }));
        expect(res.status).toBe(422);
        expect(await res.json()).toEqual({
          message: "The scientific name has already been taken. (and 3 more errors)",
          errors: {
            scientific_name: ["The scientific name has already been taken."],
            category: ["The selected category is invalid."],
            habit: ["The habit field must not be greater than 50 characters."],
            tidal_zone: ["The selected tidal zone is invalid."],
          },
        });

        const required = await POST(json("POST", "", {}));
        expect(Object.keys((await required.json()).errors)).toEqual(["local_name", "scientific_name", "family", "category", "iucn_status", "habit", "tidal_zone", "source"]);

        // Editing a species may keep its own scientific name, but not take another's
        const { rows: full } = await db.query<Record<string, unknown>>("select local_name, scientific_name, family, category, iucn_status, habit, tidal_zone, zone_note, source from mangrove_species where id = $1", [rows[0].id]);
        expect((await PUT(json("PUT", `/${rows[0].id}`, full[0]), ctx(rows[0].id))).status).toBe(200);
        const taken = await PUT(json("PUT", `/${rows[0].id}`, { ...full[0], scientific_name: rows[1].scientific_name }), ctx(rows[0].id));
        expect((await taken.json()).errors).toEqual({ scientific_name: ["The scientific name has already been taken."] });
      });

      it("adds a species at the end of the list, updates and deletes it", async () => {
        actAs(db, PLANNER);
        const created = await POST(json("POST", "", VALID));
        expect(created.status).toBe(201);
        const body = await created.json();
        expect(body.message).toBe("Species added.");
        expect(body.data).toMatchObject({ ...VALID, list_order: 19 });
        expect(Object.keys(body.data).slice(-4)).toEqual(["list_order", "updated_at", "created_at", "id"]);
        const id = body.data.id as number;

        const updated = await PUT(json("PUT", `/${id}`, { ...VALID, habit: "Shrub", zone_note: "Sandy fringe" }), ctx(id));
        expect(updated.status).toBe(200);
        expect(await updated.json()).toMatchObject({ message: "Species updated.", data: { id, habit: "Shrub", zone_note: "Sandy fringe", list_order: 19 } });

        const deleted = await DELETE(json("DELETE", `/${id}`), ctx(id));
        expect(await deleted.json()).toEqual({ message: "Species deleted." });
        const { rows } = await db.query<{ n: number }>("select count(*)::int n from mangrove_species where id = $1", [id]);
        expect(rows[0].n).toBe(0);

        const missing = await DELETE(json("DELETE", `/${id}`), ctx(id));
        expect(missing.status).toBe(404);
        expect(await missing.json()).toEqual({ message: `No query results for model [App\\Models\\MangroveSpecies] ${id}` });
      });
    });
  });
}
