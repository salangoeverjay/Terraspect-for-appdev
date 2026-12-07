import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/admin/users/route";
import { DELETE, PUT } from "@/app/api/admin/users/[id]/route";
import {
  ADD_USER_MESSAGE,
  deleteRefusal,
  EMAIL_UNCHANGEABLE_MESSAGE,
  LAST_ADMIN_MESSAGE,
  OWN_ACCOUNT_MESSAGE,
  OWN_ROLE_MESSAGE,
  PASSWORD_UNSETTABLE_MESSAGE,
  profileUpdateRefusal,
} from "@/lib/admin/users";
import { actAs, ADMIN, PLANNER, SECOND_ADMIN, VIEWER } from "./support/auth-mock";
import { pgliteSupabase } from "./support/pglite-supabase";

/** Run by tests/admin/admin-reports.test.ts on its shared PGlite database (see there). */
export function usersSuite(getDb: () => PGlite): void {
  describe("Admin > Users", () => {
    let db: PGlite;

    // Una is this suite's own viewer to edit, so the shared Vic Viewer stays a viewer for the other suites
    const UNA = "00000000-0000-0000-0000-0000000000a1";

    beforeAll(async () => {
      db = getDb();
      await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${UNA}', 'una@test.local', '{"full_name":"Una User"}')`);
    });

    const BASE = "http://localhost/api/admin/users";
    const json = (method: string, path: string, body?: unknown) =>
      new Request(`${BASE}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "Content-Type": "application/json" } });
    const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
    const put = (id: string, body: unknown) => PUT(json("PUT", `/${id}`, body), ctx(id));
    const del = (id: string) => DELETE(json("DELETE", `/${id}`), ctx(id));

    async function profile(id: string) {
      const { rows } = await db.query<{ full_name: string; role: string }>("select full_name, role from profiles where id = $1", [id]);
      return rows[0];
    }

    describe("Admin > Users roles", () => {
      it("is for admins only: signed-out 401, viewers and planners 403 on every route", async () => {
        for (const [user, status] of [
          [null, 401],
          [VIEWER, 403],
          [PLANNER, 403],
        ] as const) {
          actAs(db, user);
          expect((await GET()).status).toBe(status);
          expect((await POST()).status).toBe(status);
          expect((await put(VIEWER, { name: "X", role: "admin" })).status).toBe(status);
          expect((await del(VIEWER)).status).toBe(status);
        }
        expect(await profile(VIEWER)).toEqual({ full_name: "Vic Viewer", role: "viewer" });
      });

      it("and the database refuses a planner's role change and user deletion too", async () => {
        const planner = pgliteSupabase(db, PLANNER);
        const update = await planner.from("profiles").update({ role: "admin" }).eq("id", PLANNER);
        expect(update.error?.message).toContain("Only an admin can change roles");
        const rpc = await planner.rpc("admin_delete_user", { target: VIEWER });
        expect(rpc.error?.message).toContain("Only an admin can delete users");
      });
    });

    describe("GET /api/admin/users", () => {
      it("lists every account by name in Laravel's user shape", async () => {
        actAs(db, ADMIN);
        const res = await GET();
        expect(res.status).toBe(200);
        const users = (await res.json()) as Record<string, unknown>[];
        expect(users.map((u) => u.name)).toEqual(["Ada Admin", "Pia Planner", "Una User", "Vic Viewer"]);
        expect(Object.keys(users[0])).toEqual(["id", "name", "email", "role", "created_at"]);
        expect(users[0]).toMatchObject({ id: ADMIN, email: "admin@test.local", role: "admin" });
      });
    });

    describe("POST /api/admin/users", () => {
      it("explains that accounts come from sign-up (422) and creates nothing", async () => {
        actAs(db, ADMIN);
        const before = await db.query<{ n: number }>("select count(*)::int n from profiles");
        const res = await POST();
        expect(res.status).toBe(422);
        expect(await res.json()).toEqual({ message: ADD_USER_MESSAGE });
        const { rows } = await db.query<{ n: number }>("select count(*)::int n from profiles");
        expect(rows[0].n).toBe(before.rows[0].n);
      });
    });

    describe("PUT /api/admin/users/{id}", () => {
      it("validates with Laravel's messages; email and password cannot be changed here", async () => {
        actAs(db, ADMIN);
        const empty = await put(UNA, { name: "", role: "" });
        expect(empty.status).toBe(422);
        expect(await empty.json()).toEqual({
          message: "The name field is required. (and 1 more error)",
          errors: { name: ["The name field is required."], role: ["The role field is required."] },
        });

        const invalid = await put(UNA, { name: "x".repeat(256), email: "new@test.local", role: "superuser", password: "Secret12345" });
        expect((await invalid.json()).errors).toEqual({
          name: ["The name field must not be greater than 255 characters."],
          email: [EMAIL_UNCHANGEABLE_MESSAGE],
          role: ["The selected role is invalid."],
          password: [PASSWORD_UNSETTABLE_MESSAGE],
        });
      });

      it("answers 404 like Laravel for an unknown or malformed id", async () => {
        actAs(db, ADMIN);
        const unknown = "00000000-0000-0000-0000-0000000000ff";
        const missing = await put(unknown, { name: "X", role: "viewer" });
        expect(missing.status).toBe(404);
        expect(await missing.json()).toEqual({ message: `No query results for model [App\\Models\\User] ${unknown}` });
        expect(await (await put("12", { name: "X", role: "viewer" })).json()).toEqual({ message: "The route api/admin/users/12 could not be found." });
      });

      it("never lets the last admin lose the admin role", async () => {
        actAs(db, ADMIN);
        const res = await put(ADMIN, { name: "Ada Admin", email: "admin@test.local", role: "planner" });
        expect(res.status).toBe(422);
        expect(await res.json()).toEqual({ message: LAST_ADMIN_MESSAGE });
        expect((await profile(ADMIN)).role).toBe("admin");
      });

      it("changes a name and role", async () => {
        actAs(db, ADMIN);
        const res = await put(UNA, { id: UNA, name: "  Una Updated ", email: "una@test.local", role: "planner", created_at: "2026-01-01" });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
          message: "User updated.",
          data: { id: UNA, name: "Una Updated", email: "una@test.local", role: "planner" },
        });
        expect(await profile(UNA)).toEqual({ full_name: "Una Updated", role: "planner" });
      });

      it("refuses demoting yourself even when another admin remains, but demotes another admin", async () => {
        await db.exec(`
          insert into auth.users (id, email, raw_user_meta_data) values ('${SECOND_ADMIN}', 'second@test.local', '{"full_name":"Sam Second"}');
          update profiles set role = 'admin' where id = '${SECOND_ADMIN}';
        `);
        actAs(db, ADMIN);
        const own = await put(ADMIN, { name: "Ada Admin", role: "viewer" });
        expect(own.status).toBe(422);
        expect(await own.json()).toEqual({ message: OWN_ROLE_MESSAGE });
        expect((await profile(ADMIN)).role).toBe("admin");

        const other = await put(SECOND_ADMIN, { name: "Sam Second", role: "planner" });
        expect(other.status).toBe(200);
        expect((await profile(SECOND_ADMIN)).role).toBe("planner");
      });
    });

    describe("DELETE /api/admin/users/{id}", () => {
      it("refuses deleting your own account", async () => {
        actAs(db, ADMIN);
        const res = await del(ADMIN);
        expect(res.status).toBe(422);
        expect(await res.json()).toEqual({ message: OWN_ACCOUNT_MESSAGE });
        expect(await profile(ADMIN)).toBeDefined();
      });

      it("answers 404 like Laravel for an unknown or malformed id", async () => {
        actAs(db, ADMIN);
        const unknown = "00000000-0000-0000-0000-0000000000ff";
        expect(await (await del(unknown)).json()).toEqual({ message: `No query results for model [App\\Models\\User] ${unknown}` });
        const malformed = await del("not-a-uuid");
        expect(malformed.status).toBe(404);
        expect(await malformed.json()).toEqual({ message: "The route api/admin/users/not-a-uuid could not be found." });
      });

      it("deletes another account through admin_delete_user (Auth user and profile)", async () => {
        actAs(db, ADMIN);
        const res = await del(SECOND_ADMIN);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ message: "User deleted." });
        const { rows } = await db.query<{ n: number }>(
          "select (select count(*) from auth.users where id = $1) + (select count(*) from profiles where id = $1) as n",
          [SECOND_ADMIN],
        );
        expect(Number(rows[0].n)).toBe(0);
      });

      it("maps the database's refusals to Laravel's messages", async () => {
        const id = "00000000-0000-0000-0000-0000000000ff";
        const cases: [Response | null, number, string][] = [
          [deleteRefusal("You cannot delete your own account", id), 422, OWN_ACCOUNT_MESSAGE],
          [deleteRefusal("The last admin cannot be deleted", id), 422, LAST_ADMIN_MESSAGE],
          [deleteRefusal("User not found", id), 404, `No query results for model [App\\Models\\User] ${id}`],
          [deleteRefusal("Only an admin can delete users", id), 403, "You do not have permission to do this."],
          [profileUpdateRefusal("The last admin cannot lose the admin role"), 422, LAST_ADMIN_MESSAGE],
          [profileUpdateRefusal("Only an admin can change roles"), 403, "You do not have permission to do this."],
        ];
        for (const [res, status, message] of cases) {
          expect(res?.status).toBe(status);
          expect(await res?.json()).toEqual({ message });
        }
        expect(deleteRefusal("connection lost", id)).toBeNull();
      });
    });
  });
}
