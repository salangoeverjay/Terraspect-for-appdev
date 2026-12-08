// The admin and report route tests share one PGlite database (schema + seed + test accounts) and
// run in this order in one file: a PGlite start costs a few seconds of CPU, and one per suite file
// slowed the whole parallel run enough to time out other files' hooks. Each suite leaves the data
// valid for the next (the report suites compute their expectations from the data as it is).
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, vi } from "vitest";
import { seededDatabase } from "../helpers/pglite";
import { printDocumentSuite } from "../reports/print-document.suite";
import { reportsSuite } from "../reports/reports.suite";
import { stubEmbedsSuite } from "../reports/stub-embeds.suite";
import { criteriaSuite } from "./criteria.suite";
import { restrictionsSuite } from "./restrictions.suite";
import { speciesSuite } from "./species.suite";
import { addTestUsers } from "./support/auth-mock";
import { usersSuite } from "./users.suite";
import { zonesSuite } from "./zones.suite";

// Route handlers get the PGlite-backed auth double instead of the cookie-based guard
vi.mock("@/lib/server/auth", async () => (await import("./support/auth-mock")).authModule);

let db: PGlite;

beforeAll(async () => {
  db = await seededDatabase();
  await addTestUsers(db);
}, 60_000);

afterAll(async () => {
  await db.close();
});

const getDb = () => db;

stubEmbedsSuite(getDb);
zonesSuite(getDb);
criteriaSuite(getDb);
restrictionsSuite(getDb);
speciesSuite(getDb);
usersSuite(getDb);
reportsSuite(getDb);
printDocumentSuite(getDb);
