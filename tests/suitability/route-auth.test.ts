// The staff routes run the real requireRole() guard: signed out → 401, viewer → 403, staff get through.
// Only the Supabase server client is replaced, by a stub that answers the auth and profile lookups.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured: true, supabaseUrl: "http://supabase.test", supabaseKey: "anon" }));

const session: { user: { id: string; email: string } | null; role: string } = { user: null, role: "viewer" };
const tablesQueried: string[] = [];

/** supabase-js stand-in: the signed-in user, their profile, and a criteria count of 7 for anything else. */
function stubClient() {
  return {
    auth: { getUser: async () => ({ data: { user: session.user }, error: null }) },
    from(table: string) {
      tablesQueried.push(table);
      const answer = table === "profiles" ? { data: { full_name: "Test", role: session.role }, error: null } : { data: null, error: null, count: 7 };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "order", "limit", "in", "maybeSingle"]) {
        builder[method] = () => builder;
      }
      builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(answer).then(resolve);

      return builder;
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => stubClient() }));

const { POST: calculate } = await import("@/app/api/suitability/calculate/route");
const { POST: nlp } = await import("@/app/api/suitability/nlp/route");
const { POST: compute } = await import("@/app/api/admin/ahp/compute/route");
const { POST: apply } = await import("@/app/api/admin/ahp/apply/route");
const { GET: show } = await import("@/app/api/suitability/[id]/route");

const ROUTES = { calculate, nlp, compute, apply };

const post = (body: unknown) =>
  new Request("http://localhost/api/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  session.user = null;
  session.role = "viewer";
  tablesQueried.length = 0;
});

describe.each(Object.entries(ROUTES))("POST %s", (_name, handler) => {
  it("answers 401 when signed out, without touching any table", async () => {
    const response = await handler(post({}));
    expect(response.status).toBe(401);
    expect(await response.json()).toStrictEqual({ message: "Unauthenticated." });
    expect(tablesQueried).toEqual([]);
  });

  it("answers 403 to a viewer, reading only their profile", async () => {
    session.user = { id: "00000000-0000-0000-0000-00000000000c", email: "viewer@panabo.gov.ph" };
    const response = await handler(post({}));
    expect(response.status).toBe(403);
    expect(await response.json()).toStrictEqual({ message: "You do not have permission to do this." });
    expect(tablesQueried).toEqual(["profiles"]);
  });

  it.each(["admin", "planner"])("lets a %s through to validation", async (role) => {
    session.user = { id: "00000000-0000-0000-0000-00000000000a", email: "staff@panabo.gov.ph" };
    session.role = role;
    const response = await handler(post({}));
    expect(response.status).toBe(422);
    expect(await response.json()).toHaveProperty("errors");
  });
});

describe("GET /api/suitability/[id]", () => {
  it("answers a non-numeric id with Laravel's route-not-found 404", async () => {
    const { NextRequest } = await import("next/server");
    const request = new NextRequest("http://localhost/api/suitability/abc");
    const response = await show(request, { params: Promise.resolve({ id: "abc" }) });
    expect(response.status).toBe(404);
    expect(await response.json()).toStrictEqual({ message: "The route suitability/abc could not be found." });
  });
});
