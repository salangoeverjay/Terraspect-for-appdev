import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/admin/restrictions/route";
import { DELETE, PUT } from "@/app/api/admin/restrictions/[id]/route";
import { actAs, ADMIN, PLANNER, VIEWER } from "./support/auth-mock";

/** Run by tests/admin/admin-reports.test.ts on its shared PGlite database (see there). */
export function restrictionsSuite(getDb: () => PGlite): void {
  describe("Admin > Restrictions", () => {
    let db: PGlite;

    beforeAll(async () => {
      db = getDb();
    });

    const BASE = "http://localhost/api/admin/restrictions";
    const json = (method: string, path: string, body?: unknown) =>
      new Request(`${BASE}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "Content-Type": "application/json" } });
    const ctx = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });

    const VALID = { restriction_name: "  Riverbank easement ", restriction_type: "Buffer", description: "" };

    describe("Admin > Restrictions roles", () => {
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
        const { rows } = await db.query<{ n: number }>("select count(*)::int n from environmental_restrictions");
        expect(rows[0].n).toBe(5);
      });
    });

    describe("Admin > Restrictions", () => {
      it("lists the restrictions", async () => {
        actAs(db, PLANNER);
        const res = await GET();
        expect(res.status).toBe(200);
        const list = (await res.json()) as Record<string, unknown>[];
        expect(list).toHaveLength(5);
        expect(Object.keys(list[0])).toEqual(["restriction_id", "restriction_name", "restriction_type", "description", "created_at", "updated_at"]);
      });

      it("validates with Laravel's messages", async () => {
        actAs(db, PLANNER);
        const empty = await POST(json("POST", "", {}));
        expect(empty.status).toBe(422);
        expect(await empty.json()).toEqual({
          message: "The restriction name field is required. (and 1 more error)",
          errors: {
            restriction_name: ["The restriction name field is required."],
            restriction_type: ["The restriction type field is required."],
          },
        });

        const tooLong = await POST(json("POST", "", { restriction_name: "x".repeat(101), restriction_type: 5, description: ["no"] }));
        expect((await tooLong.json()).errors).toEqual({
          restriction_name: ["The restriction name field must not be greater than 100 characters."],
          restriction_type: ["The restriction type field must be a string."],
          description: ["The description field must be a string."],
        });
      });

      it("adds, updates and deletes a restriction (planner), unlinking it from barangays", async () => {
        actAs(db, PLANNER);
        const created = await POST(json("POST", "", VALID));
        expect(created.status).toBe(201);
        const body = await created.json();
        expect(body.message).toBe("Restriction added.");
        // Eloquent's create(): the validated values (trimmed, "" as null), the timestamps, then the key
        expect(Object.keys(body.data)).toEqual(["restriction_name", "restriction_type", "description", "updated_at", "created_at", "restriction_id"]);
        expect(body.data).toMatchObject({ restriction_name: "Riverbank easement", restriction_type: "Buffer", description: null });
        const id = body.data.restriction_id as number;
        await db.query("insert into zone_restrictions (restriction_id, zone_unit_id) values ($1, 1)", [id]);

        const updated = await PUT(json("PUT", `/${id}`, { restriction_name: "Riverbank easement (3 m)", restriction_type: "Buffer", description: "Water Code" }), ctx(id));
        expect(updated.status).toBe(200);
        expect(await updated.json()).toMatchObject({
          message: "Restriction updated.",
          data: { restriction_id: id, restriction_name: "Riverbank easement (3 m)", restriction_type: "Buffer", description: "Water Code" },
        });

        const deleted = await DELETE(json("DELETE", `/${id}`), ctx(id));
        expect(deleted.status).toBe(200);
        expect(await deleted.json()).toEqual({ message: "Restriction deleted." });
        const { rows } = await db.query<{ n: number }>(
          "select (select count(*) from environmental_restrictions where restriction_id = $1) + (select count(*) from zone_restrictions where restriction_id = $1) as n",
          [id],
        );
        expect(Number(rows[0].n)).toBe(0);
      });

      it("answers 404 like Laravel", async () => {
        actAs(db, ADMIN);
        const missing = await PUT(json("PUT", "/999", VALID), ctx(999));
        expect(missing.status).toBe(404);
        expect(await missing.json()).toEqual({ message: "No query results for model [App\\Models\\EnvironmentalRestriction] 999" });
        expect(await (await DELETE(json("DELETE", "/999"), ctx(999))).json()).toEqual({
          message: "No query results for model [App\\Models\\EnvironmentalRestriction] 999",
        });
        expect(await (await DELETE(json("DELETE", "/x1"), ctx("x1"))).json()).toEqual({ message: "The route api/admin/restrictions/x1 could not be found." });
      });
    });
  });
}
