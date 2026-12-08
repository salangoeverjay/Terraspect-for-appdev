import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));

const { parseZoneId, respond, routeNotFound } = await import("@/lib/reforestation/http");
const { ReforestationHttpError } = await import("@/lib/reforestation/service");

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

describe("respond (route error handling)", () => {
  it("passes a ReforestationHttpError through as Laravel's message and status", async () => {
    const response = await respond(async () => {
      throw new ReforestationHttpError(404, "No query results.");
    });
    expect(response.status).toBe(404);
    expect(await response.json()).toStrictEqual({ message: "No query results." });
  });

  it("answers an unexpected error with Laravel's JSON 500 and logs it, not Next's HTML error page", async () => {
    const failure = new Error("connection refused");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await respond(async () => {
        throw failure;
      });
      expect(response.status).toBe(500);
      expect(await response.json()).toStrictEqual({ message: "Server Error" });
      expect(logged).toHaveBeenCalledWith(failure);
    } finally {
      logged.mockRestore();
    }
  });
});
