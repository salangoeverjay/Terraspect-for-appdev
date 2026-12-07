import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { GET, PUT } from "@/app/api/admin/criteria/route";
import { actAs, ADMIN, PLANNER, VIEWER } from "./support/auth-mock";

/** Run by tests/admin/admin-reports.test.ts on its shared PGlite database (see there). */
export function criteriaSuite(getDb: () => PGlite): void {
  describe("Admin > AHP Weights", () => {
    let db: PGlite;

    beforeAll(async () => {
      db = getDb();
    });

    const TYPES = ["commercial", "residential", "industrial", "agricultural", "reforestation"] as const;
    type Row = { criteria_id: number } & Record<`${(typeof TYPES)[number]}_weight`, number>;

    const put = (body: unknown) =>
      PUT(new Request("http://localhost/api/admin/criteria", { method: "PUT", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));

    /** Criteria rows saved in the last minute (none until the first successful save). */
    async function recentlyUpdated(): Promise<number> {
      const { rows } = await db.query<{ n: number }>("select count(*)::int n from suitability_criteria where updated_at > now() - interval '1 minute'");
      return rows[0].n;
    }

    async function currentWeights(): Promise<Row[]> {
      const { rows } = await db.query<Row>(
        `select criteria_id::int, ${TYPES.map((t) => `${t}_weight::float8 as ${t}_weight`).join(", ")} from suitability_criteria order by criteria_id`,
      );
      return rows;
    }

    describe("GET /api/admin/criteria", () => {
      it("refuses signed-out visitors (401) and viewers (403)", async () => {
        actAs(db, null);
        expect((await GET()).status).toBe(401);
        actAs(db, VIEWER);
        expect((await GET()).status).toBe(403);
      });

      it("lists the seven criteria with their weights as Laravel's numeric strings", async () => {
        actAs(db, PLANNER);
        const res = await GET();
        expect(res.status).toBe(200);
        const criteria = (await res.json()) as Record<string, unknown>[];
        expect(criteria.map((c) => c.criteria_id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(Object.keys(criteria[0])).toEqual([
          "criteria_id",
          "criteria_name",
          "default_weight",
          "commercial_weight",
          "residential_weight",
          "industrial_weight",
          "agricultural_weight",
          "reforestation_weight",
          "description",
          "created_at",
          "updated_at",
        ]);
        for (const c of criteria) {
          for (const key of ["default_weight", ...TYPES.map((t) => `${t}_weight`)]) {
            expect(c[key]).toMatch(/^\d\.\d{4}$/);
          }
        }
      });
    });

    describe("PUT /api/admin/criteria", () => {
      it("refuses signed-out visitors (401) and viewers (403)", async () => {
        const rows = await currentWeights();
        actAs(db, null);
        expect((await put(rows)).status).toBe(401);
        actAs(db, VIEWER);
        expect((await put(rows)).status).toBe(403);
      });

      it("validates each row with Laravel's wildcard messages", async () => {
        actAs(db, PLANNER);
        const res = await put([{ criteria_id: 999, commercial_weight: 2, residential_weight: "x", industrial_weight: -0.5, agricultural_weight: 0.1 }]);
        expect(res.status).toBe(422);
        expect(await res.json()).toEqual({
          message: "The selected 0.criteria id is invalid. (and 4 more errors)",
          errors: {
            "0.criteria_id": ["The selected 0.criteria id is invalid."],
            "0.commercial_weight": ["The 0.commercial weight field must not be greater than 1."],
            "0.residential_weight": ["The 0.residential weight field must be a number."],
            "0.industrial_weight": ["The 0.industrial weight field must be at least 0."],
            "0.reforestation_weight": ["The 0.reforestation weight field is required."],
          },
        });
      });

      it("needs every criterion exactly once", async () => {
        actAs(db, PLANNER);
        const rows = await currentWeights();
        const missing = await put(rows.slice(1));
        expect(missing.status).toBe(422);
        expect(await missing.json()).toEqual({
          message: "Send the weights of every criterion exactly once.",
          errors: { criteria: ["Send the weights of every criterion exactly once."] },
        });

        const duplicate = await put([...rows.slice(1), rows[1]]);
        expect((await duplicate.json()).errors).toEqual({ criteria: ["Send the weights of every criterion exactly once."] });

        expect((await (await put({})).json()).errors).toEqual({ criteria: ["Send the weights of every criterion exactly once."] });

        // Nothing is written when the check fails
        expect(await currentWeights()).toEqual(rows);
        expect(await recentlyUpdated()).toBe(0);
      });

      it("needs each land use's weights to add up to 1", async () => {
        actAs(db, PLANNER);
        const rows = await currentWeights();
        const before = await currentWeights();
        rows[0].commercial_weight += 0.1;
        const heaviest = rows.reduce((a, b) => (b.reforestation_weight > a.reforestation_weight ? b : a));
        heaviest.reforestation_weight -= 0.25;
        const res = await put(rows);
        expect(res.status).toBe(422);
        expect(await res.json()).toEqual({
          message: "The commercial weights must add up to 1 (they add up to 1.100). (and 1 more error)",
          errors: {
            commercial_weight: ["The commercial weights must add up to 1 (they add up to 1.100)."],
            reforestation_weight: ["The reforestation weights must add up to 1 (they add up to 0.750)."],
          },
        });

        // Nothing is written when a column does not add up, not even the rows that were fine
        expect(await currentWeights()).toEqual(before);
        expect(await recentlyUpdated()).toBe(0);
      });

      it("allows a column to be off by at most 0.001", async () => {
        actAs(db, PLANNER);
        const original = await currentWeights();
        const off = (delta: number) => original.map((r, i) => (i === 0 ? { ...r, commercial_weight: r.commercial_weight + delta } : r));

        const tooFar = await put(off(0.002));
        expect(tooFar.status).toBe(422);
        expect((await tooFar.json()).errors).toEqual({ commercial_weight: ["The commercial weights must add up to 1 (they add up to 1.002)."] });
        expect(await recentlyUpdated()).toBe(0);

        expect((await put(off(0.0005))).status).toBe(200);
        expect((await put(original)).status).toBe(200);
        expect(await currentWeights()).toEqual(original);
      });

      it("saves every weight together and keeps the names (planner and admin)", async () => {
        actAs(db, PLANNER);
        const rows = await currentWeights();
        const before = await db.query<{ criteria_name: string }>("select criteria_name from suitability_criteria order by criteria_id");
        // Swap two commercial weights: the column still adds up to 1
        [rows[0].commercial_weight, rows[1].commercial_weight] = [rows[1].commercial_weight, rows[0].commercial_weight];
        const res = await put(rows.map((r) => ({ ...r, commercial_weight: String(r.commercial_weight) })));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ message: "All criteria weights saved." });
        expect(await currentWeights()).toEqual(rows);

        const after = await db.query<{ criteria_name: string; fresh: boolean }>(
          "select criteria_name, updated_at > now() - interval '1 minute' as fresh from suitability_criteria order by criteria_id",
        );
        expect(after.rows.map((r) => r.criteria_name)).toEqual(before.rows.map((r) => r.criteria_name));
        expect(after.rows.every((r) => r.fresh)).toBe(true);

        actAs(db, ADMIN);
        expect((await put(rows)).status).toBe(200);
      });
    });
  });
}
