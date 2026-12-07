import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReforestationHttpError, ReforestationService } from "@/lib/reforestation/service";
import { numberFormat, percentText, planTimestamp } from "@/lib/reforestation/format";
import { seededDatabase } from "../helpers/pglite";
import { sqlReforestationSource } from "./source";

type Fixture = { request: { path: string }; status: number; body: Record<string, unknown> };
const fixture = (name: string): Fixture => JSON.parse(readFileSync(`tests/fixtures/laravel/${name}.json`, "utf8"));

let db: PGlite;
const service = () => new ReforestationService(sqlReforestationSource(db));

/** Normalise numeric strings the way PGlite and Laravel differ: none here; timestamps are stripped. */
const withoutTimestamp = (body: Record<string, unknown>) => {
  const { generated_at, ...rest } = body;
  void generated_at;

  return rest;
};

async function failure(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    if (error instanceof ReforestationHttpError) {
      return { status: error.status, body: { message: error.message } };
    }
    throw error;
  }
  throw new Error("expected a ReforestationHttpError");
}

beforeAll(async () => {
  db = await seededDatabase();
});

afterAll(async () => {
  await db.close();
});

describe("GET /api/reforestation", () => {
  it("equals the Laravel fixture", async () => {
    const f = fixture("reforestation");
    expect(await service().index()).toStrictEqual(f.body);
  });
});

describe("GET /api/reforestation/sites", () => {
  it("equals the Laravel fixture", async () => {
    const f = fixture("reforestation__sites");
    expect({ data: await service().siteValidation() }).toStrictEqual(f.body);
  });
});

describe.each([4, 11])("zone %i", (id) => {
  it("match equals the Laravel fixture", async () => {
    const f = fixture(`reforestation__${id}__match`);
    expect(f.status).toBe(200);
    expect(await service().match(id)).toStrictEqual(f.body);
  });

  it("report equals the Laravel fixture, apart from generated_at", async () => {
    const f = fixture(`reforestation__${id}__report`);
    const ours = await service().report(id, new Date("2026-12-07T19:46:04Z"));
    expect(ours.generated_at).toBe("2026-12-07 19:46:04");
    expect(withoutTimestamp(ours)).toStrictEqual(withoutTimestamp(f.body));
    expect(Object.keys(ours)).toStrictEqual(Object.keys(f.body));
  });
});

describe("zone 12 (outside the study area)", () => {
  it("match is the fixture's 422", async () => {
    const f = fixture("reforestation__12__match");
    expect(await failure(() => service().match(12))).toStrictEqual({ status: f.status, body: f.body });
  });

  it("report is the fixture's 422", async () => {
    const f = fixture("reforestation__12__report");
    expect(await failure(() => service().report(12))).toStrictEqual({ status: f.status, body: f.body });
  });

  it("the print data is refused the same way", async () => {
    const f = fixture("reforestation__12__match");
    expect(await failure(() => service().plan(12))).toStrictEqual({ status: 422, body: f.body });
  });
});

describe("unknown zone", () => {
  it("is a 404 with Laravel's findOrFail message", async () => {
    expect(await failure(() => service().match(9999))).toStrictEqual({
      status: 404,
      body: { message: "No query results for model [App\\Models\\ZoneUnit] 9999" },
    });
  });
});

describe("plan (the print page data)", () => {
  it("carries the zone, mangrove, sites of the zone, restrictions and the timestamp", async () => {
    const plan = await service().plan(4, new Date("2026-12-07T19:46:04Z"));
    const sites = fixture("reforestation__sites").body.data as { sites: { zone_unit_id: number }[] };
    expect(plan.zone.unit_name).toBe("J.P. Laurel");
    expect(plan.sites).toHaveLength(sites.sites.filter((s) => s.zone_unit_id === 4).length);
    expect(plan.restrictions).toHaveLength(3);
    expect(plan.generatedAt).toBe("December 7, 2026 · 7:46 PM");
    expect(plan.mangrove.species.length).toBe(18);
  });
});

describe("format helpers", () => {
  it("number_format rounds half away from zero and groups thousands", () => {
    expect(numberFormat(609, 1)).toBe("609.0");
    expect(numberFormat(1234567.891, 2)).toBe("1,234,567.89");
    expect(numberFormat(2.675, 2)).toBe("2.68");
    expect(numberFormat(0.5, 0)).toBe("1");
  });

  it("sprintf %.0f", () => {
    expect(percentText(87.5)).toBe("88");
    expect(percentText(0)).toBe("0");
  });

  it("formats the plan timestamp like PHP's 'F j, Y · g:i A'", () => {
    expect(planTimestamp(new Date("2026-01-05T00:05:00Z"))).toBe("January 5, 2026 · 12:05 AM");
    expect(planTimestamp(new Date("2026-06-30T12:00:00Z"))).toBe("June 30, 2026 · 12:00 PM");
  });
});
