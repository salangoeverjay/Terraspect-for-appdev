// Runs supabase/schema.sql and seed.sql in an in-memory Postgres (PGlite) and checks the
// Row Level Security rules the app relies on. Supabase's auth schema is stubbed.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

const ADMIN = "00000000-0000-0000-0000-00000000000a";
const PLANNER = "00000000-0000-0000-0000-00000000000b";
const VIEWER = "00000000-0000-0000-0000-00000000000c";
const OTHER = "00000000-0000-0000-0000-00000000000d";

/** Row counts of the Laravel tables in the hosted `laravel` schema. */
const LARAVEL_COUNTS: Record<string, number> = {
  zone_units: 40,
  population_projections: 120,
  zone_hazard_data: 40,
  zone_soil_data: 40,
  zone_zoning_data: 385,
  suitability_criteria: 7,
  suitability_analyses: 162,
  tree_species: 7,
  environmental_restrictions: 5,
  zone_restrictions: 48,
  reports: 0,
  reforestation_sites: 13,
  mangrove_species: 18,
};

const READABLE_BY_EVERYONE = Object.keys(LARAVEL_COUNTS).filter((table) => table !== "reports");

const schemaSql = readFileSync("supabase/schema.sql", "utf8");
const seedSql = readFileSync("supabase/seed.sql", "utf8");

let db: PGlite;

/** Runs SQL as a signed-in Supabase user (role "authenticated" with that user's id). */
async function as<T = Record<string, unknown>>(userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${userId}', false); set role authenticated;`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
  }
}

/** Runs SQL as a signed-out visitor (role "anon"). */
async function asAnon<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false); set role anon;");
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec("reset role;");
  }
}

/** A fresh PGlite with Supabase's auth schema and API roles stubbed. */
async function newDatabase() {
  const database = new PGlite();
  await database.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    -- Like Supabase: the API roles get table privileges on everything created in public,
    -- and schema.sql narrows them where it needs to (e.g. profiles columns).
    grant usage on schema public to anon, authenticated;
    alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated;
    alter default privileges in schema public grant usage on sequences to anon, authenticated;
  `);
  return database;
}

beforeAll(async () => {
  db = await newDatabase();
  await db.exec(schemaSql);
  await db.exec(seedSql);
  await db.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${ADMIN}', 'admin@test.local', '{"full_name":"Ada Admin"}'),
      ('${PLANNER}', 'planner@test.local', '{"full_name":"Pia Planner"}'),
      ('${VIEWER}', 'viewer@test.local', '{"full_name":"Vic Viewer"}'),
      ('${OTHER}', 'other@test.local', '{"full_name":"Oli Other"}');
    update public.profiles set role = 'admin' where id = '${ADMIN}';
    update public.profiles set role = 'planner' where id = '${PLANNER}';
  `);
});

describe("schema", () => {
  it("can be run again on top of itself, with the seed, without errors", async () => {
    const fresh = await newDatabase();
    await fresh.exec(schemaSql);
    await fresh.exec(seedSql);
    await fresh.exec(schemaSql);
    await fresh.exec(seedSql);
    const rows = await fresh.query<{ n: number }>("select count(*)::int n from zone_units");
    expect(rows.rows[0].n).toBe(40);
    await fresh.close();
  });

  it("can be added next to the old app tables without touching them (hosted rollout)", async () => {
    const fresh = await newDatabase();
    await fresh.exec("create table public.barangays (id integer primary key); insert into public.barangays values (1), (2);");
    const additive = schemaSql.replace(/-- BEGIN old-app drops[\s\S]*?-- END old-app drops/, "");
    expect(additive).not.toMatch(/drop table/);
    await fresh.exec(additive);
    await fresh.exec(seedSql);
    const rows = await fresh.query<{ n: number }>("select count(*)::int n from public.barangays");
    expect(rows.rows[0].n).toBe(2);
    await fresh.close();
  });

  it("has a pending-hosted.sql that re-applies cleanly on top of the schema", async () => {
    const fresh = await newDatabase();
    await fresh.exec(schemaSql);
    const pendingSql = readFileSync("supabase/pending-hosted.sql", "utf8");
    await fresh.exec(pendingSql);
    await fresh.exec(pendingSql);
    const policies = await fresh.query<{ policyname: string }>(
      "select policyname from pg_policies where schemaname = 'public' and tablename = 'profiles' and cmd = 'SELECT'",
    );
    expect(policies.rows).toEqual([{ policyname: "Read own profile or admin reads all" }]);
    const functions = await fresh.query<{ proname: string }>(
      "select proname from pg_proc where pronamespace = 'public'::regnamespace and proname in ('profile_names', 'active_report_count') order by proname",
    );
    expect(functions.rows.map((r) => r.proname)).toEqual(["active_report_count", "profile_names"]);
    await fresh.close();
  });

  it("turns on Row Level Security for every public table", async () => {
    const rows = await db.query<{ relname: string }>(
      "select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity",
    );
    expect(rows.rows).toEqual([]);
  });

  it("links analyses and reports to profiles, not Laravel users", async () => {
    const rows = await db.query<{ column_name: string; data_type: string }>(
      `select column_name, data_type from information_schema.columns
       where table_schema = 'public' and ((table_name = 'suitability_analyses' and column_name = 'user_id')
         or (table_name = 'reports' and column_name = 'generated_by')) order by column_name`,
    );
    expect(rows.rows).toEqual([
      { column_name: "generated_by", data_type: "uuid" },
      { column_name: "user_id", data_type: "uuid" },
    ]);
  });
});

describe("seed data", () => {
  it("has the same row counts as the Laravel tables", async () => {
    for (const [table, count] of Object.entries(LARAVEL_COUNTS)) {
      const rows = await db.query<{ n: number }>(`select count(*)::int n from public.${table}`);
      expect({ table, n: rows.rows[0].n }).toEqual({ table, n: count });
    }
  });

  it("keeps the Laravel ids, no Laravel user links, and AHP weights that total 1 per land use", async () => {
    const zone = await db.query<{ unit_name: string }>("select unit_name from zone_units where zone_unit_id = 2");
    expect(zone.rows[0].unit_name).toBe("Cagangohan");
    const totals = await db.query<Record<string, string>>(
      `select sum(commercial_weight)::text c, sum(residential_weight)::text r, sum(industrial_weight)::text i,
              sum(agricultural_weight)::text a, sum(reforestation_weight)::text f from suitability_criteria`,
    );
    expect(Object.values(totals.rows[0]).map(Number)).toEqual([1, 1, 1, 1, 1]);
    const owners = await db.query<{ n: number }>("select count(*)::int n from suitability_analyses where user_id is not null");
    expect(owners.rows[0].n).toBe(0);
  });

  it("continues the id sequences after the seeded ids", async () => {
    const rows = await as<{ analysis_id: string }>(
      PLANNER,
      `insert into suitability_analyses (zone_unit_id, analysis_type, suitability_level)
       values (1, 'commercial', 'Low Suitability') returning analysis_id`,
    );
    expect(Number(rows[0].analysis_id)).toBe(163);
    await as(PLANNER, "delete from suitability_analyses where analysis_id = $1", [rows[0].analysis_id]);
  });
});

describe("reference data", () => {
  it("is readable by signed-out visitors and viewers", async () => {
    for (const table of READABLE_BY_EVERYONE) {
      const anon = await asAnon<{ n: number }>(`select count(*)::int n from ${table}`);
      const viewer = await as<{ n: number }>(VIEWER, `select count(*)::int n from ${table}`);
      expect({ table, anon: anon[0].n, viewer: viewer[0].n }).toEqual({
        table,
        anon: LARAVEL_COUNTS[table],
        viewer: LARAVEL_COUNTS[table],
      });
    }
  });

  it("cannot be changed by signed-out visitors", async () => {
    expect(await asAnon("update zone_units set population_2020 = 1 returning zone_unit_id")).toEqual([]);
    expect(await asAnon("delete from tree_species returning species_id")).toEqual([]);
    await expect(asAnon("insert into environmental_restrictions (restriction_name, restriction_type) values ('X', 'Y')")).rejects.toThrow(
      /row-level security/,
    );
  });

  it("cannot be changed by a viewer", async () => {
    expect(await as(VIEWER, "update suitability_criteria set commercial_weight = 0.5 where criteria_id = 1 returning criteria_id")).toEqual([]);
    expect(await as(VIEWER, "delete from suitability_analyses returning analysis_id")).toEqual([]);
    expect(await as(VIEWER, "update zone_hazard_data set flood_high_ha = 0 returning id")).toEqual([]);
    await expect(
      as(
        VIEWER,
        "insert into mangrove_species (list_order, local_name, scientific_name, family, category, iucn_status, habit, tidal_zone, source) values (99, 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x')",
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("can be changed by a planner (AHP weights, zones, species, restrictions)", async () => {
    const weights = await as<{ commercial_weight: string }>(
      PLANNER,
      "update suitability_criteria set commercial_weight = 0.25 where criteria_id = 1 returning commercial_weight",
    );
    expect(Number(weights[0].commercial_weight)).toBe(0.25);
    expect(await as(PLANNER, "update zone_units set elevation_max = elevation_max where zone_unit_id = 1 returning zone_unit_id")).toHaveLength(1);
    const species = await as<{ species_id: string }>(
      PLANNER,
      `insert into tree_species (common_name, scientific_name, soil_preference, elevation_range, temperature_range, salinity_level)
       values ('Test', 'Testus testus', 'Loam', '0-100', '25-30', 'None') returning species_id`,
    );
    expect(await as(PLANNER, "delete from tree_species where species_id = $1 returning species_id", [species[0].species_id])).toHaveLength(1);
    const restriction = await as<{ restriction_id: string }>(
      ADMIN,
      "insert into environmental_restrictions (restriction_name, restriction_type) values ('Buffer', 'Test') returning restriction_id",
    );
    expect(
      await as(ADMIN, "delete from environmental_restrictions where restriction_id = $1 returning restriction_id", [restriction[0].restriction_id]),
    ).toHaveLength(1);
  });

  it("keeps population projections and reforestation sites read-only, even for staff", async () => {
    expect(await as(ADMIN, "update population_projections set population = 1 returning projection_id")).toEqual([]);
    expect(await as(PLANNER, "delete from reforestation_sites returning id")).toEqual([]);
  });

  it("credits a new analysis to the signed-in planner and refuses crediting someone else", async () => {
    const rows = await as<{ user_id: string; analysis_id: string }>(
      PLANNER,
      "insert into suitability_analyses (zone_unit_id, analysis_type, suitability_level) values (1, 'commercial', 'Low Suitability') returning user_id, analysis_id",
    );
    expect(rows[0].user_id).toBe(PLANNER);
    await as(PLANNER, "delete from suitability_analyses where analysis_id = $1", [rows[0].analysis_id]);
    await expect(
      as(
        PLANNER,
        `insert into suitability_analyses (zone_unit_id, analysis_type, suitability_level, user_id) values (1, 'commercial', 'Low Suitability', '${ADMIN}')`,
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("reports", () => {
  it("are hidden from viewers and signed-out visitors and readable by staff", async () => {
    const report = await as<{ id: string; generated_by: string }>(
      PLANNER,
      "insert into reports (report_type, barangay, zone_unit_id) values ('suitability', 'Gredu', 3) returning id, generated_by",
    );
    expect(report[0].generated_by).toBe(PLANNER);
    expect(await as(VIEWER, "select id from reports")).toEqual([]);
    expect(await asAnon("select id from reports")).toEqual([]);
    expect(await as(ADMIN, "select id from reports")).toHaveLength(1);
    await expect(as(VIEWER, "insert into reports (report_type) values ('suitability')")).rejects.toThrow(/row-level security/);
    expect(await as(ADMIN, "delete from reports where id = $1 returning id", [report[0].id])).toHaveLength(1);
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

  it("lets a viewer change their own name but not someone else's", async () => {
    expect(await as(VIEWER, "update profiles set full_name = 'Vic V.' where id = $1 returning full_name", [VIEWER])).toEqual([
      { full_name: "Vic V." },
    ]);
    expect(await as(VIEWER, "update profiles set full_name = 'Hacked' where id = $1 returning id", [OTHER])).toEqual([]);
  });

  it("stops users, admins included, from changing a profile's email or created_at through the API", async () => {
    await expect(as(VIEWER, "update profiles set email = 'admin@test.local' where id = $1", [VIEWER])).rejects.toThrow(/permission denied/);
    await expect(as(VIEWER, "update profiles set created_at = now() - interval '1 year' where id = $1", [VIEWER])).rejects.toThrow(
      /permission denied/,
    );
    await expect(as(ADMIN, "update profiles set email = 'x@test.local' where id = $1", [VIEWER])).rejects.toThrow(/permission denied/);
    const rows = await db.query<{ email: string }>("select email from profiles where id = $1", [VIEWER]);
    expect(rows.rows[0].email).toBe("viewer@test.local");
  });

  it("still rejects an email change in the trigger if the column grant is ever widened", async () => {
    await db.exec("grant update (email) on public.profiles to authenticated;");
    try {
      await expect(as(VIEWER, "update profiles set email = 'admin@test.local' where id = $1", [VIEWER])).rejects.toThrow(
        /Only the name and role/,
      );
    } finally {
      await db.exec("revoke update (email) on public.profiles from authenticated;");
    }
  });

  it("lets the SQL Editor (no signed-in user) fix a profile's email", async () => {
    const rows = await db.query<{ email: string }>("update profiles set email = 'other2@test.local' where id = $1 returning email", [OTHER]);
    expect(rows.rows[0].email).toBe("other2@test.local");
    await db.query("update profiles set email = 'other@test.local' where id = $1", [OTHER]);
  });

  it("lets an admin change another user's role", async () => {
    const rows = await as(ADMIN, "update profiles set role = 'planner' where id = $1 returning role", [OTHER]);
    expect(rows).toEqual([{ role: "planner" }]);
    await as(ADMIN, "update profiles set role = 'viewer' where id = $1", [OTHER]);
  });

  it("stops the last admin from giving up the admin role", async () => {
    await expect(as(ADMIN, "update profiles set role = 'planner' where id = $1", [ADMIN])).rejects.toThrow(/last admin/);
  });

  it("lets an admin step down when another admin remains", async () => {
    await as(ADMIN, "update profiles set role = 'admin' where id = $1", [OTHER]);
    expect(await as(OTHER, "update profiles set role = 'planner' where id = $1 returning role", [OTHER])).toEqual([{ role: "planner" }]);
    await as(ADMIN, "update profiles set role = 'viewer' where id = $1", [OTHER]);
  });

  it("hides other users' profiles from a viewer", async () => {
    const rows = await as(VIEWER, "select id from profiles");
    expect(rows).toEqual([{ id: VIEWER }]);
  });

  it("hides all profiles from signed-out visitors", async () => {
    expect(await asAnon("select id from profiles")).toEqual([]);
  });

  it("hides other users' profiles, emails included, from a planner", async () => {
    expect(await as(PLANNER, "select id from profiles")).toEqual([{ id: PLANNER }]);
    expect(await as(PLANNER, "select email from profiles where id = $1", [VIEWER])).toEqual([]);
    expect(await as(PLANNER, "select email from profiles where id = $1", [ADMIN])).toEqual([]);
  });

  it("still lets an admin list every profile with its email (Admin > Users)", async () => {
    const rows = await as<{ id: string; email: string }>(ADMIN, "select id, email from profiles order by id");
    expect(rows.map((r) => r.id)).toEqual([ADMIN, PLANNER, VIEWER, OTHER]);
    expect(rows.find((r) => r.id === VIEWER)?.email).toBe("viewer@test.local");
  });
});

describe("profile_names", () => {
  const call = "select id, full_name from public.profile_names($1::uuid[]) order by id";

  it("gives a planner the names (and only the names) of the given profiles", async () => {
    const rows = await as(PLANNER, call, [[ADMIN, OTHER]]);
    expect(rows).toEqual([
      { id: ADMIN, full_name: "Ada Admin" },
      { id: OTHER, full_name: "Oli Other" },
    ]);
  });

  it("gives an admin the names too", async () => {
    expect(await as(ADMIN, call, [[PLANNER]])).toEqual([{ id: PLANNER, full_name: "Pia Planner" }]);
  });

  it("gives a viewer no rows", async () => {
    expect(await as(VIEWER, call, [[ADMIN, PLANNER, VIEWER]])).toEqual([]);
  });

  it("cannot be called by signed-out visitors", async () => {
    await expect(asAnon(call, [[ADMIN]])).rejects.toThrow(/permission denied/);
  });
});

describe("admin_delete_user", () => {
  const DOOMED = "00000000-0000-0000-0000-0000000000ee";

  it("lets an admin delete another user and their profile", async () => {
    await db.exec(`insert into auth.users (id, email) values ('${DOOMED}', 'doomed@test.local')`);
    await as(ADMIN, "select public.admin_delete_user($1)", [DOOMED]);
    const left = await db.query<{ n: number }>(
      "select (select count(*) from auth.users where id = $1)::int + (select count(*) from profiles where id = $1)::int n",
      [DOOMED],
    );
    expect(left.rows[0].n).toBe(0);
  });

  it("refuses planners, viewers and signed-out visitors", async () => {
    await expect(as(PLANNER, "select public.admin_delete_user($1)", [OTHER])).rejects.toThrow(/Only an admin/);
    await expect(as(VIEWER, "select public.admin_delete_user($1)", [OTHER])).rejects.toThrow(/Only an admin/);
    await expect(asAnon("select public.admin_delete_user($1)", [OTHER])).rejects.toThrow(/permission denied/);
  });

  it("refuses to delete your own account", async () => {
    await expect(as(ADMIN, "select public.admin_delete_user($1)", [ADMIN])).rejects.toThrow(/your own account/);
  });

  it("reports an unknown user", async () => {
    await expect(as(ADMIN, "select public.admin_delete_user($1)", ["00000000-0000-0000-0000-0000000000ff"])).rejects.toThrow(/not found/);
  });

  it("leaves the analyses and reports of a deleted user without an owner", async () => {
    await db.exec(`insert into auth.users (id, email) values ('${DOOMED}', 'doomed@test.local')`);
    await as(ADMIN, "update profiles set role = 'planner' where id = $1", [DOOMED]);
    const report = await as<{ id: string }>(DOOMED, "insert into reports (report_type) values ('suitability') returning id");
    await as(ADMIN, "select public.admin_delete_user($1)", [DOOMED]);
    const rows = await db.query<{ generated_by: string | null }>("select generated_by from reports where id = $1", [report[0].id]);
    expect(rows.rows[0].generated_by).toBeNull();
    await db.query("delete from reports where id = $1", [report[0].id]);
  });
});
