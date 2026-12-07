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

  it("counts reports that are not archived", async () => {
    await ctx.db.exec(`
      insert into reports (report_type, status) values ('suitability', 'Final'), ('suitability', 'Draft'), ('suitability', 'Archived');
    `);
    try {
      expect((await dashboardStats(ctx.source())).report_count).toBe(2);
    } finally {
      await ctx.db.exec("delete from reports");
    }
  });
});
