import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dashboardStats } from "@/lib/places/dashboard";
import { seededDatabase } from "../helpers/pglite";
import { fixture, sqlPlacesSource } from "./sql-places-data";

let db: PGlite;

beforeAll(async () => {
  db = await seededDatabase();
});

afterAll(async () => {
  await db.close();
});

describe("GET /api/dashboard-stats", () => {
  it("equals the Laravel fixture", async () => {
    const golden = await fixture("api__dashboard-stats.json");
    expect(golden.status).toBe(200);
    expect(await dashboardStats(sqlPlacesSource(db))).toStrictEqual(golden.body);
  });

  it("counts reports that are not archived", async () => {
    await db.exec(`
      insert into reports (report_type, status) values ('suitability', 'Final'), ('suitability', 'Draft'), ('suitability', 'Archived');
    `);
    try {
      expect((await dashboardStats(sqlPlacesSource(db))).report_count).toBe(2);
    } finally {
      await db.exec("delete from reports");
    }
  });
});
