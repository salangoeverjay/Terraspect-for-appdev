import { describe, expect, it } from "vitest";
import { dashboardStats } from "@/lib/places/dashboard";
import { fixture } from "../sql-places-data";
import { ctx } from "../context";

describe("GET /api/dashboard-stats", () => {
  it("equals the Laravel fixture", async () => {
    const golden = await fixture("api__dashboard-stats.json");
    expect(golden.status).toBe(200);
    expect(await dashboardStats(ctx.source())).toStrictEqual(golden.body);
  });

  it("counts the reports that are not archived through active_report_count(), for anon too, without exposing them", async () => {
    const planner = "00000000-0000-4000-8000-00000000a4a1";
    const viewer = "00000000-0000-4000-8000-00000000a4a2";
    const as = (userId: string) => ctx.db.exec(`reset role; select set_config('request.jwt.claim.sub', '${userId}', false); set role ${userId ? "authenticated" : "anon"};`);
    await ctx.db.exec(`
      insert into auth.users (id, email) values ('${planner}', 'places-planner@test.local'), ('${viewer}', 'places-viewer@test.local');
      update public.profiles set role = 'planner' where id = '${planner}';
    `);

    let ids: number[] = [];
    try {
      // Staff write reports under RLS
      await as(planner);
      const inserted = await ctx.db.query<{ id: number }>(
        "insert into reports (report_type, status) values ('suitability', 'Final'), ('suitability', 'Draft'), ('suitability', 'Review'), ('suitability', 'Archived') returning id",
      );
      ids = inserted.rows.map((row) => Number(row.id));
      expect(ids).toHaveLength(4);

      // Signed out: the count is right, the rows stay hidden
      await as("");
      expect((await dashboardStats(ctx.source())).report_count).toBe(3);
      expect((await ctx.db.query<{ n: number }>("select count(*)::int as n from reports")).rows[0].n).toBe(0);

      // A viewer is signed in but not staff: same
      await as(viewer);
      expect((await ctx.db.query<{ n: number }>("select public.active_report_count()::int as n")).rows[0].n).toBe(3);
      expect((await ctx.db.query<{ n: number }>("select count(*)::int as n from reports")).rows[0].n).toBe(0);

      // Staff see the rows and the same count
      await as(planner);
      expect((await ctx.db.query<{ n: number }>("select count(*)::int as n from reports where status not in ('Archived')")).rows[0].n).toBe(3);
      expect((await dashboardStats(ctx.source())).report_count).toBe(3);
    } finally {
      await ctx.db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
      await ctx.db.query("delete from reports where id = any($1::bigint[])", [ids]);
      await ctx.db.query("delete from auth.users where id = any($1::uuid[])", [[planner, viewer]]);
    }
  });
});
