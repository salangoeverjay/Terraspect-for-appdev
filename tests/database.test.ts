// Runs supabase/schema.sql and seed.sql in an in-memory Postgres (PGlite) and checks the
// Row Level Security rules the app relies on. Supabase's auth schema is stubbed.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

const ADMIN = "00000000-0000-0000-0000-00000000000a";
const PLANNER = "00000000-0000-0000-0000-00000000000b";
const VIEWER = "00000000-0000-0000-0000-00000000000c";
const OTHER = "00000000-0000-0000-0000-00000000000d";

let db: PGlite;

/** Runs SQL as a signed-in Supabase user (role "authenticated" with that user's id). */
async function as<T = Record<string, unknown>>(userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${userId}', false); set role authenticated;`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec("reset role;");
  }
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
  `);
  await db.exec(readFileSync("supabase/schema.sql", "utf8"));
  await db.exec(readFileSync("supabase/seed.sql", "utf8"));
  await db.exec(`
    grant usage on schema public to anon, authenticated;
    grant select, insert, update, delete on all tables in schema public to anon, authenticated;
    grant usage on all sequences in schema public to authenticated;
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${ADMIN}', 'admin@test.local', '{"full_name":"Ada Admin"}'),
      ('${PLANNER}', 'planner@test.local', '{"full_name":"Pia Planner"}'),
      ('${VIEWER}', 'viewer@test.local', '{"full_name":"Vic Viewer"}'),
      ('${OTHER}', 'other@test.local', '{"full_name":"Oli Other"}');
    update public.profiles set role = 'admin' where id = '${ADMIN}';
    update public.profiles set role = 'planner' where id = '${PLANNER}';
  `);
});

describe("seed data", () => {
  it("loads 40 barangays, 7 criteria and 162 assessments with weights totalling 1 per land use", async () => {
    const counts = await db.query<{ b: number; c: number; a: number; s: number }>(
      `select (select count(*) from barangays)::int b, (select count(*) from criteria)::int c,
              (select count(*) from land_assessments)::int a, (select count(*) from criterion_scores)::int s`,
    );
    expect(counts.rows[0]).toEqual({ b: 40, c: 7, a: 162, s: 162 * 7 });
    const totals = await db.query<{ total: string }>("select sum(weight)::text total from criterion_weights group by land_use");
    expect(totals.rows.map((r) => Number(r.total))).toEqual([1, 1, 1, 1, 1]);
  });
});

describe("profiles", () => {
  it("creates a viewer profile for every new user", async () => {
    const rows = await db.query<{ role: string; full_name: string }>("select role, full_name from profiles where id = $1", [VIEWER]);
    expect(rows.rows[0]).toEqual({ role: "viewer", full_name: "Vic Viewer" });
  });

  it("stops a viewer from making themself admin", async () => {
    await expect(as(VIEWER, "update profiles set role = 'admin' where id = $1", [VIEWER])).rejects.toThrow(/Only an admin/);
  });

  it("lets an admin change a role", async () => {
    const rows = await as(ADMIN, "update profiles set role = 'planner' where id = $1 returning role", [OTHER]);
    expect(rows).toEqual([{ role: "planner" }]);
    await as(ADMIN, "update profiles set role = 'viewer' where id = $1", [OTHER]);
  });

  it("hides other users' profiles from a viewer", async () => {
    const rows = await as(VIEWER, "select id from profiles");
    expect(rows).toEqual([{ id: VIEWER }]);
  });
});

describe("AHP weights", () => {
  it("are readable by everyone but only admins can change them", async () => {
    const viewerUpdate = await as(VIEWER, "update criterion_weights set weight = 0.5 where criterion_id = 1 and land_use = 'commercial' returning weight");
    expect(viewerUpdate).toEqual([]);
    const adminUpdate = await as<{ weight: string }>(ADMIN, "update criterion_weights set weight = 0.25 where criterion_id = 1 and land_use = 'commercial' returning weight");
    expect(Number(adminUpdate[0].weight)).toBe(0.25);
  });
});

describe("site proposals", () => {
  let viewerProposal: number;

  it("lets a signed-in user file a pending proposal", async () => {
    const rows = await as<{ id: number; status: string; created_by: string }>(
      VIEWER,
      "insert into site_proposals (barangay_id, land_use, title, area_ha) values (2, 'commercial', 'Market annex', 1.5) returning id, status, created_by",
    );
    expect(rows[0].status).toBe("pending");
    expect(rows[0].created_by).toBe(VIEWER);
    viewerProposal = rows[0].id;
  });

  it("does not let a user file a proposal as someone else or pre-approve it", async () => {
    await expect(
      as(VIEWER, `insert into site_proposals (barangay_id, land_use, title, area_ha, created_by) values (2, 'commercial', 'Fake', 1, '${OTHER}')`),
    ).rejects.toThrow(/row-level security/);
    await expect(
      as(VIEWER, "insert into site_proposals (barangay_id, land_use, title, area_ha, status) values (2, 'commercial', 'Sneaky', 1, 'approved')"),
    ).rejects.toThrow(/row-level security/);
  });

  it("hides a user's proposals from other viewers but shows them to planners", async () => {
    expect(await as(OTHER, "select id from site_proposals")).toEqual([]);
    expect(await as(PLANNER, "select id from site_proposals")).toEqual([{ id: viewerProposal }]);
  });

  it("stops the owner from approving their own proposal", async () => {
    await expect(as(VIEWER, "update site_proposals set status = 'approved' where id = $1", [viewerProposal])).rejects.toThrow(/Only planners and admins/);
  });

  it("lets a planner review it and records who reviewed", async () => {
    const rows = await as<{ status: string; reviewed_by: string }>(
      PLANNER,
      "update site_proposals set status = 'approved', review_note = 'Fits the CLUP' where id = $1 returning status, reviewed_by",
      [viewerProposal],
    );
    expect(rows[0]).toEqual({ status: "approved", reviewed_by: PLANNER });
  });

  it("locks a reviewed proposal against owner edits and deletes", async () => {
    await expect(as(VIEWER, "update site_proposals set title = 'Changed' where id = $1", [viewerProposal])).rejects.toThrow(/can no longer be edited/);
    expect(await as(VIEWER, "delete from site_proposals where id = $1 returning id", [viewerProposal])).toEqual([]);
  });

  it("lets an admin delete any proposal", async () => {
    expect(await as(ADMIN, "delete from site_proposals where id = $1 returning id", [viewerProposal])).toEqual([{ id: viewerProposal }]);
  });
});
