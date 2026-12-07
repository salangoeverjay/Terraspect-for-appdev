import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { GET } from "@/app/api/admin/zones/route";
import { PUT } from "@/app/api/admin/zones/[id]/route";
import { actAs, PLANNER, VIEWER, ADMIN } from "./support/auth-mock";

/** Run by tests/admin/admin-reports.test.ts on its shared PGlite database (see there). */
export function zonesSuite(getDb: () => PGlite): void {
  describe("Admin > Zones", () => {
    let db: PGlite;

    beforeAll(async () => {
      db = getDb();
    });

    const url = (path: string) => `http://localhost/api/admin/zones${path}`;
    const put = (id: string, body: unknown) =>
      PUT(new Request(url(`/${id}`), { method: "PUT", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }), {
        params: Promise.resolve({ id }),
      });

    const VALID = {
      unit_name: "Cagangohan",
      unit_type: "Urban",
      total_area_ha: "123.4",
      settlement_tier: "Emerging",
      elevation_min: "2",
      elevation_max: 40,
      salinity_level: "Low",
    };

    async function zoneId(name: string): Promise<number> {
      const { rows } = await db.query<{ id: number }>("select zone_unit_id::int as id from zone_units where unit_name = $1", [name]);
      return rows[0].id;
    }

    describe("GET /api/admin/zones", () => {
      it("refuses signed-out visitors (401) and viewers (403)", async () => {
        actAs(db, null);
        expect((await GET()).status).toBe(401);
        expect(await (await GET()).json()).toEqual({ message: "Unauthenticated." });
        actAs(db, VIEWER);
        const res = await GET();
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ message: "You do not have permission to do this." });
      });

      it("lists the 40 barangays by name with Laravel's columns and decimal:2 area", async () => {
        actAs(db, PLANNER);
        const res = await GET();
        expect(res.status).toBe(200);
        const zones = (await res.json()) as Record<string, unknown>[];
        expect(zones).toHaveLength(40);
        const names = zones.map((z) => z.unit_name as string);
        const { rows } = await db.query<{ unit_name: string }>("select unit_name from zone_units order by unit_name");
        expect(names).toEqual(rows.map((r) => r.unit_name));
        const floirendo = zones.find((z) => z.unit_name === "A.O. Floirendo");
        expect(Object.keys(floirendo!)).toEqual([
          "zone_unit_id",
          "unit_name",
          "unit_type",
          "total_area_ha",
          "settlement_tier",
          "dominant_soil_type",
          "dominant_slope_class",
          "land_capability_class",
          "elevation_min",
          "elevation_max",
          "salinity_level",
        ]);
        expect(floirendo).toMatchObject({ zone_unit_id: 12, total_area_ha: "3867.00", unit_type: "Rural", settlement_tier: "Minor_Growth" });
      });
    });

    describe("PUT /api/admin/zones/{id}", () => {
      it("refuses signed-out visitors and viewers, and the database refuses a viewer's write too", async () => {
        const id = String(await zoneId("Cagangohan"));
        actAs(db, null);
        expect((await put(id, VALID)).status).toBe(401);
        actAs(db, VIEWER);
        expect((await put(id, VALID)).status).toBe(403);

        // RLS: a viewer's update reaches no row
        await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${VIEWER}', false); set role authenticated;`);
        const result = await db.query("update zone_units set unit_type = 'Rural' where zone_unit_id = $1 returning 1", [id]);
        await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
        expect(result.rows).toEqual([]);
      });

      it("answers 404 like Laravel for a non-numeric id and an unknown zone", async () => {
        actAs(db, PLANNER);
        const bad = await put("abc", VALID);
        expect(bad.status).toBe(404);
        expect(await bad.json()).toEqual({ message: "The route api/admin/zones/abc could not be found." });

        const missing = await put("9999", VALID);
        expect(missing.status).toBe(404);
        expect(await missing.json()).toEqual({ message: "No query results for model [App\\Models\\ZoneUnit] 9999" });
      });

      it("validates with Laravel's messages", async () => {
        actAs(db, PLANNER);
        const id = String(await zoneId("Cagangohan"));

        const empty = await put(id, {});
        expect(empty.status).toBe(422);
        expect(await empty.json()).toEqual({
          message: "The unit type field is required. (and 5 more errors)",
          errors: {
            unit_type: ["The unit type field is required."],
            total_area_ha: ["The total area ha field is required."],
            settlement_tier: ["The settlement tier field is required."],
            elevation_min: ["The elevation min field is required."],
            elevation_max: ["The elevation max field is required."],
            salinity_level: ["The salinity level field is required."],
          },
        });

        const invalid = await put(id, { ...VALID, unit_name: "New Name", unit_type: "Suburb", total_area_ha: -1, elevation_min: "1.5", elevation_max: "  ", salinity_level: "Extreme" });
        expect(await invalid.json()).toEqual({
          message: "The barangay name cannot be changed. (and 5 more errors)",
          errors: {
            unit_name: ["The barangay name cannot be changed."],
            unit_type: ["The selected unit type is invalid."],
            total_area_ha: ["The total area ha field must be at least 0."],
            elevation_min: ["The elevation min field must be an integer."],
            elevation_max: ["The elevation max field is required."],
            salinity_level: ["The selected salinity level is invalid."],
          },
        });

        const notNumbers = await put(id, { ...VALID, total_area_ha: "lots", elevation_min: -3 });
        expect((await notNumbers.json()).errors).toEqual({
          total_area_ha: ["The total area ha field must be a number."],
          elevation_min: ["The elevation min field must be at least 0."],
        });
      });

      it("saves the zone (planner) and answers with the whole zone, area as decimal:2", async () => {
        actAs(db, PLANNER);
        const id = await zoneId("Cagangohan");
        const res = await put(String(id), { ...VALID, unit_name: "  Cagangohan " });
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.message).toBe("Zone updated.");
        expect(body.data).toMatchObject({
          zone_unit_id: id,
          unit_name: "Cagangohan",
          unit_type: "Urban",
          total_area_ha: "123.40",
          settlement_tier: "Emerging",
          elevation_min: "2",
          elevation_max: 40,
          salinity_level: "Low",
        });
        expect(typeof body.data.population_density).toBe("string");
        expect(body.data.saturation_index).toMatch(/^\d\.\d{4}$/);

        const { rows } = await db.query<Record<string, unknown>>(
          "select unit_type, total_area_ha::text as area, elevation_min, salinity_level, updated_at > now() - interval '1 minute' as fresh from zone_units where zone_unit_id = $1",
          [id],
        );
        expect(rows[0]).toEqual({ unit_type: "Urban", area: "123.40", elevation_min: 2, salinity_level: "Low", fresh: true });
      });

      it("lets an admin save too", async () => {
        actAs(db, ADMIN);
        const id = await zoneId("Cagangohan");
        expect((await put(String(id), VALID)).status).toBe(200);
      });
    });
  });
}
