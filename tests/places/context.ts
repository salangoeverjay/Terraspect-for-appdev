// One seeded PGlite database for every places suite (tests/places/places.test.ts imports them all), so the
// domain adds one database load to the parallel test run instead of five.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll } from "vitest";
import type { PlacesSource } from "@/lib/places/data";
import { seededDatabase } from "../helpers/pglite";
import { sqlPlacesSource } from "./sql-places-data";

export const ctx = {} as { db: PGlite; source: () => PlacesSource };

beforeAll(async () => {
  ctx.db = await seededDatabase();
  ctx.source = () => sqlPlacesSource(ctx.db);
}, 120_000);

afterAll(async () => {
  await ctx.db?.close();
});
