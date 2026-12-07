import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));

const { parseZoneId, routeNotFound } = await import("@/lib/reforestation/http");

describe("zone id parsing (Laravel whereNumber)", () => {
  it("accepts digits only", () => {
    expect(parseZoneId("4")).toBe(4);
    expect(parseZoneId("0012")).toBe(12);
    for (const bad of ["abc", "4a", "-4", "4.5", "", " 4", "99999999999999999999"]) {
      expect(parseZoneId(bad)).toBeNull();
    }
  });

  it("answers an unmatched route with Laravel's 404 message", async () => {
    const response = routeNotFound("reforestation/abc/match");
    expect(response.status).toBe(404);
    expect(await response.json()).toStrictEqual({ message: "The route reforestation/abc/match could not be found." });
  });
});
