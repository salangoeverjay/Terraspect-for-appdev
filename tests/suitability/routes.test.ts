// The suitability routes against one seeded PGlite database (one per file keeps the parallel test run
// within vitest's hook timeout). The read-only suites run first: the later ones store analyses and
// change the AHP weights.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe } from "vitest";
import { seededDatabase } from "../helpers/pglite";
import { ahpRouteTests } from "./ahp-routes.suite";
import { analysisRouteTests } from "./analysis-routes.suite";
import { methodRouteTests } from "./method-routes.suite";
import { readRouteTests } from "./read-routes.suite";
import { addUsers } from "./sql-store";

let shared: Promise<PGlite> | null = null;

/** The seeded database with an admin, a planner and a viewer, created once for this file. */
function database(): Promise<PGlite> {
  shared ??= seededDatabase().then(async (db) => {
    await addUsers(db);

    return db;
  });

  return shared;
}

beforeAll(async () => {
  await database();
}, 120_000);

afterAll(async () => {
  await (await database()).close();
});

describe("public reads (index, rankings, summary, breakdown, show)", () => readRouteTests(database));
describe("method comparison and sensitivity", () => methodRouteTests(database));
describe("staff analysis runs (calculate, nlp)", () => analysisRouteTests(database));
describe("AHP compute and apply", () => ahpRouteTests(database));
